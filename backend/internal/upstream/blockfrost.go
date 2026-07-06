package upstream

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"sync"
)

// Blockfrost queries a Blockfrost-compatible instance (run-your-own: no
// /api/v0 prefix, no project_id header).
type Blockfrost struct {
	URL    string
	Client *http.Client
}

// get decodes a JSON response into out; a 404 reports found=false, no error.
func (b *Blockfrost) get(path string, out any) (found bool, err error) {
	resp, err := b.Client.Get(b.URL + path)
	if err != nil {
		return false, fmt.Errorf("blockfrost: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return false, nil
	}
	if resp.StatusCode == http.StatusBadRequest {
		// Blockfrost rejected the request content (e.g. a malformed or
		// wrong-network address): the client's fault, so surface it as an
		// RPCError, which the server maps to a 400.
		var e struct {
			Message string `json:"message"`
		}
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		if json.Unmarshal(body, &e) != nil || e.Message == "" {
			e.Message = fmt.Sprintf("blockfrost %s: status 400", path)
		}
		return false, &RPCError{Code: resp.StatusCode, Message: e.Message}
	}
	if resp.StatusCode != http.StatusOK {
		return false, fmt.Errorf("blockfrost %s: status %d", path, resp.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(out); err != nil {
		return false, fmt.Errorf("blockfrost %s: %w", path, err)
	}
	return true, nil
}

func (b *Blockfrost) Tx(hash string) (TxLookup, error) {
	var tx struct {
		BlockHeight uint64 `json:"block_height"`
		BlockTime   int64  `json:"block_time"`
	}
	found, err := b.get("/txs/"+url.PathEscape(hash), &tx)
	if err != nil || !found {
		return TxLookup{}, err
	}
	return TxLookup{Found: true, Height: tx.BlockHeight, Timestamp: tx.BlockTime}, nil
}

func (b *Blockfrost) AddressTxs(addr string, page, count int) ([]TxSummary, error) {
	var list []struct {
		TxHash      string `json:"tx_hash"`
		BlockHeight uint64 `json:"block_height"`
		BlockTime   int64  `json:"block_time"`
	}
	path := fmt.Sprintf("/addresses/%s/transactions?page=%d&count=%d&order=desc", url.PathEscape(addr), page, count)
	if _, err := b.get(path, &list); err != nil { // 404 = address never used
		return nil, err
	}

	// One utxos request per tx, with bounded concurrency.
	txs := make([]TxSummary, len(list))
	errs := make([]error, len(list))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 4)
	for i, item := range list {
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			txs[i] = TxSummary{Hash: item.TxHash, Height: item.BlockHeight, Timestamp: item.BlockTime}
			errs[i] = b.fillIO(&txs[i])
		}()
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			return nil, err
		}
	}
	return txs, nil
}

type bfAmount struct {
	Unit     string `json:"unit"`
	Quantity string `json:"quantity"`
}

type bfIO struct {
	Address    string     `json:"address"`
	Amount     []bfAmount `json:"amount"`
	Collateral bool       `json:"collateral"`
	Reference  bool       `json:"reference"`
}

func (b *Blockfrost) fillIO(tx *TxSummary) error {
	var utxos struct {
		Inputs  []bfIO `json:"inputs"`
		Outputs []bfIO `json:"outputs"`
	}
	if _, err := b.get("/txs/"+url.PathEscape(tx.Hash)+"/utxos", &utxos); err != nil {
		return err
	}
	var err error
	if tx.Inputs, err = fromBFIOs(utxos.Inputs); err != nil {
		return err
	}
	tx.Outputs, err = fromBFIOs(utxos.Outputs)
	return err
}

func fromBFIOs(ios []bfIO) ([]TxIO, error) {
	out := make([]TxIO, 0, len(ios))
	for _, in := range ios {
		if in.Collateral || in.Reference { // not part of the actual transfer
			continue
		}
		v, err := fromBFAmounts(in.Amount)
		if err != nil {
			return nil, err
		}
		out = append(out, TxIO{Address: in.Address, Native: v.Native, Assets: v.Assets})
	}
	return out, nil
}

// fromBFAmounts flattens a Blockfrost amount array into a Value, sorted for a
// deterministic response.
func fromBFAmounts(amounts []bfAmount) (Value, error) {
	v := Value{Native: "0", Assets: []Asset{}}
	for _, a := range amounts {
		q, err := parseAmount(a.Quantity)
		if err != nil {
			return Value{}, err
		}
		if a.Unit == "lovelace" {
			v.Native = q
			continue
		}
		v.Assets = append(v.Assets, Asset{Unit: splitUnit(a.Unit), Quantity: q})
	}
	sort.Slice(v.Assets, func(i, j int) bool { return v.Assets[i].Unit < v.Assets[j].Unit })
	return v, nil
}

// splitUnit converts Blockfrost's "<policy><nameHex>" concatenation into the
// API's "<policy>.<nameHex>" (policy ids are 28 bytes = 56 hex chars).
func splitUnit(unit string) string {
	if len(unit) < 56 {
		return unit
	}
	return unit[:56] + "." + unit[56:]
}

// The methods below serve cardano chains that have no Ogmios upstream
// (blockfrost-only mode, e.g. Prime testnet).

// Tip returns the chain tip from /blocks/latest as (absolute slot, hash),
// matching the Ogmios tip shape.
func (b *Blockfrost) Tip() (slot uint64, hash string, err error) {
	var block struct {
		Slot uint64 `json:"slot"`
		Hash string `json:"hash"`
	}
	found, err := b.get("/blocks/latest", &block)
	if err != nil {
		return 0, "", err
	}
	if !found {
		return 0, "", fmt.Errorf("blockfrost: no latest block")
	}
	return block.Slot, block.Hash, nil
}

// AddressBalance flattens the amount array of /addresses/{addr}. Blockfrost
// 404s for a never-used address: that is an empty balance, not an error.
func (b *Blockfrost) AddressBalance(addr string) (Value, error) {
	var info struct {
		Amount []bfAmount `json:"amount"`
	}
	if _, err := b.get("/addresses/"+url.PathEscape(addr), &info); err != nil {
		return Value{}, err
	}
	return fromBFAmounts(info.Amount)
}

// AddressUTXOs pages through /addresses/{addr}/utxos. A 404 means a
// never-used address: no UTxOs, not an error. In blockfrost-only mode the
// scriptRef field carries the reference script *hash* (Blockfrost does not
// return the script body here), unlike the full script object Ogmios gives.
func (b *Blockfrost) AddressUTXOs(addr string) ([]UTXO, error) {
	const pageSize = 100
	utxos := []UTXO{}
	for page := 1; ; page++ {
		var items []struct {
			TxHash              string     `json:"tx_hash"`
			OutputIndex         uint32     `json:"output_index"`
			Address             string     `json:"address"`
			Amount              []bfAmount `json:"amount"`
			DataHash            string     `json:"data_hash"`
			InlineDatum         string     `json:"inline_datum"`
			ReferenceScriptHash string     `json:"reference_script_hash"`
		}
		path := fmt.Sprintf("/addresses/%s/utxos?page=%d&count=%d", url.PathEscape(addr), page, pageSize)
		found, err := b.get(path, &items)
		if err != nil {
			return nil, err
		}
		if !found {
			return utxos, nil
		}
		for _, it := range items {
			value, err := fromBFAmounts(it.Amount)
			if err != nil {
				return nil, err
			}
			u := UTXO{
				TxHash:    it.TxHash,
				Index:     it.OutputIndex,
				Address:   it.Address,
				Value:     value,
				DatumHash: it.DataHash,
				Datum:     it.InlineDatum,
			}
			if u.Address == "" {
				u.Address = addr
			}
			if it.ReferenceScriptHash != "" {
				u.ScriptRef, _ = json.Marshal(it.ReferenceScriptHash)
			}
			utxos = append(utxos, u)
		}
		if len(items) < pageSize {
			return utxos, nil
		}
	}
}

// LatestParameters returns /epochs/latest/parameters verbatim; the client's
// Lucid provider maps the Blockfrost shape.
func (b *Blockfrost) LatestParameters() (json.RawMessage, error) {
	var raw json.RawMessage
	found, err := b.get("/epochs/latest/parameters", &raw)
	if err != nil {
		return nil, err
	}
	if !found {
		return nil, fmt.Errorf("blockfrost: protocol parameters not found")
	}
	return raw, nil
}
