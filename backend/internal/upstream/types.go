// Package upstream contains small clients for the services walletd fronts:
// Ogmios, EVM JSON-RPC nodes, cardano indexers (Blockfrost/Koios), etherscan
// style explorers and CoinGecko. All chain amounts are decimal strings — they
// can exceed float64/uint64 range, so they are parsed via big.Int and never
// pass through a float.
package upstream

import (
	"fmt"
	"math/big"
	"sort"
)

type Asset struct {
	// Unit is "<policyIdHex>.<assetNameHex>".
	Unit     string `json:"unit"`
	Quantity string `json:"quantity"`
}

// Value is a flattened multi-asset amount: native coin plus other assets.
type Value struct {
	Native string  `json:"native"`
	Assets []Asset `json:"assets"`
}

type TxIO struct {
	Address string  `json:"address"`
	Native  string  `json:"native"`
	Assets  []Asset `json:"assets,omitempty"`
}

type TxSummary struct {
	Hash      string `json:"hash"`
	Height    uint64 `json:"height,omitempty"`
	Timestamp int64  `json:"timestamp,omitempty"`
	Fee       string `json:"fee,omitempty"`
	Inputs    []TxIO `json:"inputs"`
	Outputs   []TxIO `json:"outputs"`
}

// TxLookup is the result of a transaction confirmation lookup.
type TxLookup struct {
	Found     bool   `json:"found"`
	Height    uint64 `json:"height,omitempty"`
	Timestamp int64  `json:"timestamp,omitempty"`
}

// CardanoIndexer is the normalized surface both Blockfrost and Koios provide.
type CardanoIndexer interface {
	Tx(hash string) (TxLookup, error)
	AddressTxs(addr string, page, count int) ([]TxSummary, error)
}

// parseAmount validates an upstream decimal amount and normalizes it.
func parseAmount(s string) (string, error) {
	n, ok := new(big.Int).SetString(s, 10)
	if !ok {
		return "", fmt.Errorf("invalid amount %q", s)
	}
	return n.String(), nil
}

// sumInto adds a decimal amount string into acc.
func sumInto(acc *big.Int, s string) error {
	n, ok := new(big.Int).SetString(s, 10)
	if !ok {
		return fmt.Errorf("invalid amount %q", s)
	}
	acc.Add(acc, n)
	return nil
}

// SumValues aggregates a set of Values into one, e.g. UTxOs into a balance.
// Assets are merged by unit and sorted for a deterministic response.
func SumValues(values []Value) (Value, error) {
	native := new(big.Int)
	byUnit := map[string]*big.Int{}
	for _, v := range values {
		if err := sumInto(native, v.Native); err != nil {
			return Value{}, err
		}
		for _, a := range v.Assets {
			acc, ok := byUnit[a.Unit]
			if !ok {
				acc = new(big.Int)
				byUnit[a.Unit] = acc
			}
			if err := sumInto(acc, a.Quantity); err != nil {
				return Value{}, err
			}
		}
	}
	assets := make([]Asset, 0, len(byUnit))
	for unit, q := range byUnit {
		assets = append(assets, Asset{Unit: unit, Quantity: q.String()})
	}
	sort.Slice(assets, func(i, j int) bool { return assets[i].Unit < assets[j].Unit })
	return Value{Native: native.String(), Assets: assets}, nil
}
