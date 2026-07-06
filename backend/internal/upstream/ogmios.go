package upstream

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
)

// Ogmios is a client for the Ogmios v6 JSON-RPC-over-HTTP interface.
type Ogmios struct {
	URL    string
	Client *http.Client
}

func (o *Ogmios) call(method string, params any) (json.RawMessage, error) {
	return rpcCall(o.Client, o.URL, method, params)
}

// Tip returns the network tip: absolute slot and block header hash.
func (o *Ogmios) Tip() (slot uint64, hash string, err error) {
	raw, err := o.call("queryNetwork/tip", nil)
	if err != nil {
		return 0, "", err
	}
	var out struct {
		Slot uint64 `json:"slot"`
		ID   string `json:"id"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return 0, "", fmt.Errorf("tip: %w", err)
	}
	return out.Slot, out.ID, nil
}

// UTXO is a ledger UTxO in the wallet API shape.
type UTXO struct {
	TxHash    string          `json:"txHash"`
	Index     uint32          `json:"index"`
	Address   string          `json:"address"`
	Value     Value           `json:"value"`
	DatumHash string          `json:"datumHash,omitempty"`
	Datum     string          `json:"datum,omitempty"`
	ScriptRef json.RawMessage `json:"scriptRef,omitempty"`
}

func (o *Ogmios) UTXOs(addresses []string) ([]UTXO, error) {
	raw, err := o.call("queryLedgerState/utxo", map[string]any{"addresses": addresses})
	if err != nil {
		return nil, err
	}
	var items []struct {
		Transaction struct {
			ID string `json:"id"`
		} `json:"transaction"`
		Index   uint32 `json:"index"`
		Address string `json:"address"`
		// Amounts decode into json.Number: they can exceed float64.
		Value     map[string]map[string]json.Number `json:"value"`
		DatumHash string                            `json:"datumHash"`
		Datum     string                            `json:"datum"`
		Script    json.RawMessage                   `json:"script"`
	}
	if err := json.Unmarshal(raw, &items); err != nil {
		return nil, fmt.Errorf("utxo: %w", err)
	}
	utxos := make([]UTXO, 0, len(items))
	for _, it := range items {
		value, err := flattenValue(it.Value)
		if err != nil {
			return nil, err
		}
		utxos = append(utxos, UTXO{
			TxHash:    it.Transaction.ID,
			Index:     it.Index,
			Address:   it.Address,
			Value:     value,
			DatumHash: it.DatumHash,
			Datum:     it.Datum,
			ScriptRef: it.Script,
		})
	}
	return utxos, nil
}

// flattenValue converts Ogmios' {"ada":{"lovelace":n},"<policy>":{"<nameHex>":n}}
// into native + unit-keyed assets, sorted for a deterministic response.
func flattenValue(v map[string]map[string]json.Number) (Value, error) {
	out := Value{Native: "0", Assets: []Asset{}}
	for policy, byName := range v {
		if policy == "ada" {
			native, err := parseAmount(byName["lovelace"].String())
			if err != nil {
				return Value{}, fmt.Errorf("lovelace: %w", err)
			}
			out.Native = native
			continue
		}
		for nameHex, q := range byName {
			quantity, err := parseAmount(q.String())
			if err != nil {
				return Value{}, fmt.Errorf("asset %s.%s: %w", policy, nameHex, err)
			}
			out.Assets = append(out.Assets, Asset{Unit: policy + "." + nameHex, Quantity: quantity})
		}
	}
	sort.Slice(out.Assets, func(i, j int) bool { return out.Assets[i].Unit < out.Assets[j].Unit })
	return out, nil
}

// ProtocolParameters returns the Ogmios result object verbatim: the client's
// Lucid provider does the mapping.
func (o *Ogmios) ProtocolParameters() (json.RawMessage, error) {
	return o.call("queryLedgerState/protocolParameters", nil)
}

func (o *Ogmios) SubmitTransaction(cborHex string) (string, error) {
	raw, err := o.call("submitTransaction", map[string]any{"transaction": map[string]string{"cbor": cborHex}})
	if err != nil {
		return "", err
	}
	var out struct {
		Transaction struct {
			ID string `json:"id"`
		} `json:"transaction"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", fmt.Errorf("submit: %w", err)
	}
	return out.Transaction.ID, nil
}

func (o *Ogmios) EvaluateTransaction(cborHex string) (json.RawMessage, error) {
	return o.call("evaluateTransaction", map[string]any{"transaction": map[string]string{"cbor": cborHex}})
}
