package server

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/DavidT58/af-wallet/backend/internal/config"
	"github.com/DavidT58/af-wallet/backend/internal/upstream"
)

// chainConfig resolves {network}/{chain}; on failure it has written a 404.
func (s *Server) chainConfig(w http.ResponseWriter, r *http.Request) (config.ChainConfig, bool) {
	network, chain := r.PathValue("network"), r.PathValue("chain")
	cc, ok := s.cfg.Chain(network, chain)
	if !ok {
		writeError(w, http.StatusNotFound, fmt.Sprintf("unknown chain %s/%s", network, chain))
	}
	return cc, ok
}

func (s *Server) ogmios(cc config.ChainConfig) (*upstream.Ogmios, error) {
	if cc.OgmiosURL == "" {
		return nil, errUpstreamUnconfigured
	}
	return &upstream.Ogmios{URL: cc.OgmiosURL, Client: s.client}, nil
}

func (s *Server) evm(cc config.ChainConfig) (*upstream.EVM, error) {
	if cc.RPCURL == "" {
		return nil, errUpstreamUnconfigured
	}
	return &upstream.EVM{URL: cc.RPCURL, Client: s.client}, nil
}

func (s *Server) cardanoIndexer(cc config.ChainConfig) (upstream.CardanoIndexer, error) {
	if cc.IndexerURL == "" {
		return nil, errUpstreamUnconfigured
	}
	if cc.IndexerKind == config.IndexerKoios {
		return &upstream.Koios{URL: cc.IndexerURL, Client: s.client}, nil
	}
	return &upstream.Blockfrost{URL: cc.IndexerURL, Client: s.client}, nil
}

// bfFallback returns the Blockfrost adapter for cardano chains that have no
// Ogmios upstream but a Blockfrost-compatible indexer ("blockfrost-only
// mode", e.g. Prime testnet). tip/balance/utxos/params are then served from
// the indexer instead of Ogmios.
func (s *Server) bfFallback(cc config.ChainConfig) (*upstream.Blockfrost, bool) {
	if cc.OgmiosURL != "" || cc.IndexerURL == "" || cc.IndexerKind == config.IndexerKoios {
		return nil, false
	}
	return &upstream.Blockfrost{URL: cc.IndexerURL, Client: s.client}, true
}

// badRequestError marks upstream-layer failures caused by the client's data.
type badRequestError struct{ msg string }

func (e *badRequestError) Error() string { return e.msg }

func writeUpstreamError(w http.ResponseWriter, err error) {
	var rpcErr *upstream.RPCError
	var badReq *badRequestError
	switch {
	case errors.Is(err, errUpstreamUnconfigured):
		writeError(w, http.StatusServiceUnavailable, err.Error())
	case errors.As(err, &badReq):
		writeError(w, http.StatusBadRequest, badReq.msg)
	case errors.As(err, &rpcErr):
		// The upstream rejected the request content (bad address, invalid
		// transaction, ...): the client's fault, not the gateway's.
		writeError(w, http.StatusBadRequest, rpcErr.Message)
	default:
		writeError(w, http.StatusBadGateway, err.Error())
	}
}

type tipResponse struct {
	Chain   string `json:"chain"`
	Network string `json:"network"`
	// Block height for EVM chains, absolute slot for Cardano-style chains.
	Height uint64 `json:"height"`
	Hash   string `json:"hash,omitempty"`
}

func (s *Server) handleTip(w http.ResponseWriter, r *http.Request) {
	cc, ok := s.chainConfig(w, r)
	if !ok {
		return
	}
	tip, err := s.tip(cc)
	if err != nil {
		writeUpstreamError(w, err)
		return
	}
	tip.Chain, tip.Network = r.PathValue("chain"), r.PathValue("network")
	writeJSON(w, http.StatusOK, tip)
}

func (s *Server) tip(cc config.ChainConfig) (tipResponse, error) {
	if cc.Kind == config.KindCardano {
		if bf, ok := s.bfFallback(cc); ok {
			slot, hash, err := bf.Tip()
			return tipResponse{Height: slot, Hash: hash}, err
		}
		og, err := s.ogmios(cc)
		if err != nil {
			return tipResponse{}, err
		}
		slot, hash, err := og.Tip()
		return tipResponse{Height: slot, Hash: hash}, err
	}
	e, err := s.evm(cc)
	if err != nil {
		return tipResponse{}, err
	}
	blockHex, err := e.CallString("eth_blockNumber")
	if err != nil {
		return tipResponse{}, err
	}
	height, err := upstream.HexToUint64(blockHex)
	return tipResponse{Height: height}, err
}

func (s *Server) handleBalance(w http.ResponseWriter, r *http.Request) {
	cc, ok := s.chainConfig(w, r)
	if !ok {
		return
	}
	value, err := s.balance(cc, r.PathValue("address"))
	if err != nil {
		writeUpstreamError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, value)
}

func (s *Server) balance(cc config.ChainConfig, addr string) (upstream.Value, error) {
	if cc.Kind == config.KindCardano {
		if bf, ok := s.bfFallback(cc); ok {
			return bf.AddressBalance(addr)
		}
		og, err := s.ogmios(cc)
		if err != nil {
			return upstream.Value{}, err
		}
		utxos, err := og.UTXOs([]string{addr})
		if err != nil {
			return upstream.Value{}, err
		}
		values := make([]upstream.Value, len(utxos))
		for i, u := range utxos {
			values[i] = u.Value
		}
		return upstream.SumValues(values)
	}
	e, err := s.evm(cc)
	if err != nil {
		return upstream.Value{}, err
	}
	balHex, err := e.CallString("eth_getBalance", addr, "latest")
	if err != nil {
		return upstream.Value{}, err
	}
	native, err := upstream.HexToDecimal(balHex)
	if err != nil {
		return upstream.Value{}, err
	}
	return upstream.Value{Native: native, Assets: []upstream.Asset{}}, nil
}

func (s *Server) handleUTXOs(w http.ResponseWriter, r *http.Request) {
	cc, ok := s.chainConfig(w, r)
	if !ok {
		return
	}
	if cc.Kind != config.KindCardano {
		writeError(w, http.StatusBadRequest, "utxos are only available on cardano-kind chains")
		return
	}
	var utxos []upstream.UTXO
	var err error
	if bf, ok := s.bfFallback(cc); ok {
		utxos, err = bf.AddressUTXOs(r.PathValue("address"))
	} else {
		var og *upstream.Ogmios
		if og, err = s.ogmios(cc); err == nil {
			utxos, err = og.UTXOs([]string{r.PathValue("address")})
		}
	}
	if err != nil {
		writeUpstreamError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, utxos)
}

func (s *Server) handleParams(w http.ResponseWriter, r *http.Request) {
	cc, ok := s.chainConfig(w, r)
	if !ok {
		return
	}
	if cc.Kind == config.KindCardano {
		// Ogmios params ship under "cardano", Blockfrost params (verbatim
		// /epochs/latest/parameters) under "cardanoBf" — different shapes,
		// so the client picks its mapping by key.
		key := "cardano"
		var params json.RawMessage
		var err error
		if bf, ok := s.bfFallback(cc); ok {
			key = "cardanoBf"
			params, err = bf.LatestParameters()
		} else {
			var og *upstream.Ogmios
			if og, err = s.ogmios(cc); err == nil {
				params, err = og.ProtocolParameters()
			}
		}
		if err != nil {
			writeUpstreamError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]json.RawMessage{key: params})
		return
	}
	params, err := s.evmParams(cc)
	if err != nil {
		writeUpstreamError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"evm": params})
}

func (s *Server) evmParams(cc config.ChainConfig) (map[string]any, error) {
	e, err := s.evm(cc)
	if err != nil {
		return nil, err
	}
	chainIDHex, err := e.CallString("eth_chainId")
	if err != nil {
		return nil, err
	}
	chainID, err := upstream.HexToUint64(chainIDHex)
	if err != nil {
		return nil, err
	}
	gasHex, err := e.CallString("eth_gasPrice")
	if err != nil {
		return nil, err
	}
	gasPrice, err := upstream.HexToDecimal(gasHex)
	if err != nil {
		return nil, err
	}
	return map[string]any{"chainId": chainID, "gasPrice": gasPrice}, nil
}

// readTxBody decodes the {"tx":"<hex>"} body shared by submit and evaluate.
func readTxBody(w http.ResponseWriter, r *http.Request) (string, bool) {
	var body struct {
		Tx string `json:"tx"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil || body.Tx == "" {
		writeError(w, http.StatusBadRequest, `body must be {"tx":"<hex>"}`)
		return "", false
	}
	return body.Tx, true
}

func (s *Server) handleSubmit(w http.ResponseWriter, r *http.Request) {
	cc, ok := s.chainConfig(w, r)
	if !ok {
		return
	}
	tx, ok := readTxBody(w, r)
	if !ok {
		return
	}
	txHash, err := s.submit(cc, tx)
	if err != nil {
		writeUpstreamError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"txHash": txHash})
}

func (s *Server) submit(cc config.ChainConfig, tx string) (string, error) {
	if cc.Kind == config.KindEVM {
		e, err := s.evm(cc)
		if err != nil {
			return "", err
		}
		if !strings.HasPrefix(tx, "0x") {
			tx = "0x" + tx
		}
		return e.CallString("eth_sendRawTransaction", tx)
	}
	if cc.SubmitURL != "" {
		return s.submitCBOR(cc.SubmitURL, tx)
	}
	og, err := s.ogmios(cc)
	if err != nil {
		return "", err
	}
	return og.SubmitTransaction(tx)
}

// submitCBOR posts raw transaction bytes to a cardano-submit-api endpoint,
// which responds with the tx id as a JSON string.
func (s *Server) submitCBOR(submitURL, txHex string) (string, error) {
	raw, err := hex.DecodeString(strings.TrimPrefix(txHex, "0x"))
	if err != nil {
		return "", &badRequestError{"tx is not valid hex"}
	}
	resp, err := s.client.Post(submitURL, "application/cbor", bytes.NewReader(raw))
	if err != nil {
		return "", fmt.Errorf("submit: %w", err)
	}
	defer resp.Body.Close()
	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return "", fmt.Errorf("submit: %w", err)
	}
	if resp.StatusCode >= 300 {
		return "", &badRequestError{"submit rejected: " + strings.TrimSpace(string(respBody))}
	}
	var txHash string
	if err := json.Unmarshal(respBody, &txHash); err != nil {
		txHash = strings.Trim(strings.TrimSpace(string(respBody)), `"`)
	}
	return txHash, nil
}

func (s *Server) handleEvaluate(w http.ResponseWriter, r *http.Request) {
	cc, ok := s.chainConfig(w, r)
	if !ok {
		return
	}
	if cc.Kind != config.KindCardano {
		writeError(w, http.StatusBadRequest, "evaluate is only available on cardano-kind chains")
		return
	}
	if cc.OgmiosURL == "" {
		// A Blockfrost-compatible indexer cannot evaluate script budgets.
		writeError(w, http.StatusServiceUnavailable, "evaluate requires an ogmios upstream")
		return
	}
	tx, ok := readTxBody(w, r)
	if !ok {
		return
	}
	og, err := s.ogmios(cc)
	var result json.RawMessage
	if err == nil {
		result, err = og.EvaluateTransaction(tx)
	}
	if err != nil {
		writeUpstreamError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleTx(w http.ResponseWriter, r *http.Request) {
	cc, ok := s.chainConfig(w, r)
	if !ok {
		return
	}
	lookup, err := s.txLookup(cc, r.PathValue("hash"))
	if err != nil {
		writeUpstreamError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, lookup)
}

func (s *Server) txLookup(cc config.ChainConfig, hash string) (upstream.TxLookup, error) {
	if cc.Kind == config.KindCardano {
		idx, err := s.cardanoIndexer(cc)
		if err != nil {
			return upstream.TxLookup{}, err
		}
		return idx.Tx(hash)
	}
	e, err := s.evm(cc)
	if err != nil {
		return upstream.TxLookup{}, err
	}
	raw, err := e.Call("eth_getTransactionReceipt", hash)
	if err != nil {
		return upstream.TxLookup{}, err
	}
	var receipt *struct {
		BlockNumber string `json:"blockNumber"`
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &receipt); err != nil {
			return upstream.TxLookup{}, fmt.Errorf("receipt: %w", err)
		}
	}
	if receipt == nil {
		return upstream.TxLookup{}, nil
	}
	height, err := upstream.HexToUint64(receipt.BlockNumber)
	if err != nil {
		return upstream.TxLookup{}, fmt.Errorf("receipt block number: %w", err)
	}
	return upstream.TxLookup{Found: true, Height: height}, nil
}

func (s *Server) handleAddressTxs(w http.ResponseWriter, r *http.Request) {
	cc, ok := s.chainConfig(w, r)
	if !ok {
		return
	}
	page := max(queryInt(r, "page", 1), 1)
	count := min(max(queryInt(r, "count", 25), 1), 100)

	var history interface {
		AddressTxs(addr string, page, count int) ([]upstream.TxSummary, error)
	}
	if cc.Kind == config.KindCardano {
		if idx, err := s.cardanoIndexer(cc); err == nil {
			history = idx
		}
	} else if cc.ExplorerAPIURL != "" {
		history = &upstream.Etherscan{URL: cc.ExplorerAPIURL, Client: s.client}
	}
	if history == nil {
		writeError(w, http.StatusNotImplemented, "history not available for this chain")
		return
	}
	items, err := history.AddressTxs(r.PathValue("address"), page, count)
	if err != nil {
		writeUpstreamError(w, err)
		return
	}
	if items == nil {
		items = []upstream.TxSummary{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "page": page})
}

func queryInt(r *http.Request, key string, def int) int {
	n, err := strconv.Atoi(r.URL.Query().Get(key))
	if err != nil {
		return def
	}
	return n
}

// rpcWhitelist is the JSON-RPC surface viem needs; nothing else is forwarded.
var rpcWhitelist = map[string]bool{
	"eth_chainId": true, "eth_blockNumber": true, "eth_getBalance": true,
	"eth_gasPrice": true, "eth_maxPriorityFeePerGas": true, "eth_feeHistory": true,
	"eth_estimateGas": true, "eth_call": true, "eth_getTransactionCount": true,
	"eth_getBlockByNumber": true, "eth_getCode": true, "eth_sendRawTransaction": true,
	"eth_getTransactionReceipt": true, "eth_getTransactionByHash": true,
	"net_version": true,
}

func (s *Server) handleRPC(w http.ResponseWriter, r *http.Request) {
	cc, ok := s.chainConfig(w, r)
	if !ok {
		return
	}
	if cc.Kind != config.KindEVM {
		writeError(w, http.StatusBadRequest, "rpc passthrough is only available on evm-kind chains")
		return
	}
	if cc.RPCURL == "" {
		writeError(w, http.StatusServiceUnavailable, errUpstreamUnconfigured.Error())
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		writeError(w, http.StatusBadRequest, "read body: "+err.Error())
		return
	}
	if trimmed := bytes.TrimLeft(body, " \t\r\n"); len(trimmed) > 0 && trimmed[0] == '[' {
		writeError(w, http.StatusForbidden, "batch requests are not allowed")
		return
	}
	var req struct {
		Method string `json:"method"`
	}
	if err := json.Unmarshal(body, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON-RPC request")
		return
	}
	if !rpcWhitelist[req.Method] {
		writeError(w, http.StatusForbidden, "method not allowed: "+req.Method)
		return
	}
	resp, err := s.client.Post(cc.RPCURL, "application/json", bytes.NewReader(body))
	if err != nil {
		writeError(w, http.StatusBadGateway, "rpc: "+err.Error())
		return
	}
	defer resp.Body.Close()
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, io.LimitReader(resp.Body, 8<<20))
}
