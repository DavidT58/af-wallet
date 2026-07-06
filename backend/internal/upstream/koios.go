package upstream

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

// Koios queries a Koios v1 REST instance.
type Koios struct {
	URL    string
	Client *http.Client
}

func (k *Koios) post(path string, body, out any) error {
	raw, err := json.Marshal(body)
	if err != nil {
		return err
	}
	resp, err := k.Client.Post(k.URL+path, "application/json", bytes.NewReader(raw))
	if err != nil {
		return fmt.Errorf("koios: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("koios %s: status %d", path, resp.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(out); err != nil {
		return fmt.Errorf("koios %s: %w", path, err)
	}
	return nil
}

type koiosIO struct {
	PaymentAddr struct {
		Bech32 string `json:"bech32"`
	} `json:"payment_addr"`
	Value     string `json:"value"`
	AssetList []struct {
		PolicyID  string `json:"policy_id"`
		AssetName string `json:"asset_name"` // hex
		Quantity  string `json:"quantity"`
	} `json:"asset_list"`
}

type koiosTx struct {
	TxHash      string    `json:"tx_hash"`
	BlockHeight uint64    `json:"block_height"`
	TxTimestamp int64     `json:"tx_timestamp"`
	Fee         string    `json:"fee"`
	Inputs      []koiosIO `json:"inputs"`
	Outputs     []koiosIO `json:"outputs"`
}

func (k *Koios) txInfo(hashes []string) ([]koiosTx, error) {
	var infos []koiosTx
	err := k.post("/api/v1/tx_info", map[string]any{"_tx_hashes": hashes}, &infos)
	return infos, err
}

func (k *Koios) Tx(hash string) (TxLookup, error) {
	infos, err := k.txInfo([]string{hash})
	if err != nil || len(infos) == 0 {
		return TxLookup{}, err
	}
	return TxLookup{Found: true, Height: infos[0].BlockHeight, Timestamp: infos[0].TxTimestamp}, nil
}

func (k *Koios) AddressTxs(addr string, page, count int) ([]TxSummary, error) {
	var list []struct {
		TxHash string `json:"tx_hash"`
	}
	path := fmt.Sprintf("/api/v1/address_txs?order=block_height.desc&offset=%d&limit=%d", (page-1)*count, count)
	if err := k.post(path, map[string]any{"_addresses": []string{addr}}, &list); err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return []TxSummary{}, nil
	}
	hashes := make([]string, len(list))
	for i, item := range list {
		hashes[i] = item.TxHash
	}
	infos, err := k.txInfo(hashes)
	if err != nil {
		return nil, err
	}
	byHash := make(map[string]koiosTx, len(infos))
	for _, info := range infos {
		byHash[info.TxHash] = info
	}
	txs := make([]TxSummary, 0, len(hashes))
	for _, hash := range hashes { // keep address_txs (desc) order
		info, ok := byHash[hash]
		if !ok {
			txs = append(txs, TxSummary{Hash: hash, Inputs: []TxIO{}, Outputs: []TxIO{}})
			continue
		}
		tx := TxSummary{Hash: info.TxHash, Height: info.BlockHeight, Timestamp: info.TxTimestamp}
		if info.Fee != "" {
			if tx.Fee, err = parseAmount(info.Fee); err != nil {
				return nil, err
			}
		}
		if tx.Inputs, err = fromKoiosIOs(info.Inputs); err != nil {
			return nil, err
		}
		if tx.Outputs, err = fromKoiosIOs(info.Outputs); err != nil {
			return nil, err
		}
		txs = append(txs, tx)
	}
	return txs, nil
}

func fromKoiosIOs(ios []koiosIO) ([]TxIO, error) {
	out := make([]TxIO, 0, len(ios))
	for _, in := range ios {
		native, err := parseAmount(in.Value)
		if err != nil {
			return nil, err
		}
		txio := TxIO{Address: in.PaymentAddr.Bech32, Native: native}
		for _, a := range in.AssetList {
			q, err := parseAmount(a.Quantity)
			if err != nil {
				return nil, err
			}
			txio.Assets = append(txio.Assets, Asset{Unit: a.PolicyID + "." + a.AssetName, Quantity: q})
		}
		out = append(out, txio)
	}
	return out, nil
}
