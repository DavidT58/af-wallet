package upstream

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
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

type bfIO struct {
	Address string `json:"address"`
	Amount  []struct {
		Unit     string `json:"unit"`
		Quantity string `json:"quantity"`
	} `json:"amount"`
	Collateral bool `json:"collateral"`
	Reference  bool `json:"reference"`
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
		txio := TxIO{Address: in.Address, Native: "0"}
		for _, a := range in.Amount {
			q, err := parseAmount(a.Quantity)
			if err != nil {
				return nil, err
			}
			if a.Unit == "lovelace" {
				txio.Native = q
				continue
			}
			txio.Assets = append(txio.Assets, Asset{Unit: splitUnit(a.Unit), Quantity: q})
		}
		out = append(out, txio)
	}
	return out, nil
}

// splitUnit converts Blockfrost's "<policy><nameHex>" concatenation into the
// API's "<policy>.<nameHex>" (policy ids are 28 bytes = 56 hex chars).
func splitUnit(unit string) string {
	if len(unit) < 56 {
		return unit
	}
	return unit[:56] + "." + unit[56:]
}
