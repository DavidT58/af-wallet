package upstream

import (
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"strconv"
	"strings"
)

// EVM is a client for an Ethereum JSON-RPC node.
type EVM struct {
	URL    string
	Client *http.Client
}

func (e *EVM) Call(method string, params ...any) (json.RawMessage, error) {
	if params == nil {
		params = []any{}
	}
	return rpcCall(e.Client, e.URL, method, params)
}

// CallString invokes a method whose result is a JSON string (hex quantities, hashes).
func (e *EVM) CallString(method string, params ...any) (string, error) {
	raw, err := e.Call(method, params...)
	if err != nil {
		return "", err
	}
	var s string
	if err := json.Unmarshal(raw, &s); err != nil {
		return "", fmt.Errorf("%s: %w", method, err)
	}
	return s, nil
}

// HexToUint64 parses an 0x-prefixed JSON-RPC quantity.
func HexToUint64(s string) (uint64, error) {
	return strconv.ParseUint(strings.TrimPrefix(s, "0x"), 16, 64)
}

// HexToDecimal converts an 0x-prefixed quantity to a decimal string; wei
// balances can exceed uint64, hence big.Int.
func HexToDecimal(s string) (string, error) {
	n, ok := new(big.Int).SetString(strings.TrimPrefix(s, "0x"), 16)
	if !ok {
		return "", fmt.Errorf("invalid hex quantity %q", s)
	}
	return n.String(), nil
}
