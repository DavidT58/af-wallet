package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/DavidT58/apex-fusion-wallet/backend/internal/config"
)

const Version = "0.0.1"

type Server struct {
	cfg    *config.Config
	client *http.Client
	mux    *http.ServeMux
}

func New(cfg *config.Config) *Server {
	s := &Server{
		cfg:    cfg,
		client: &http.Client{Timeout: 15 * time.Second},
		mux:    http.NewServeMux(),
	}
	s.mux.HandleFunc("GET /healthz", s.handleHealth)
	s.mux.HandleFunc("GET /v1/chains/{network}/{chain}/tip", s.handleTip)
	s.mux.HandleFunc("/v1/bridge/{network}/", s.handleBridgeProxy)
	return s
}

func (s *Server) Handler() http.Handler {
	return corsMiddleware(s.cfg.CORSOrigins, s.mux)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "version": Version})
}

type tipResponse struct {
	Chain   string `json:"chain"`
	Network string `json:"network"`
	// Block height for EVM chains, absolute slot for Cardano-style chains.
	Height uint64 `json:"height"`
	Hash   string `json:"hash,omitempty"`
}

func (s *Server) handleTip(w http.ResponseWriter, r *http.Request) {
	network, chain := r.PathValue("network"), r.PathValue("chain")
	cc, ok := s.cfg.Chain(network, chain)
	if !ok {
		writeError(w, http.StatusNotFound, fmt.Sprintf("unknown chain %s/%s", network, chain))
		return
	}

	var (
		tip tipResponse
		err error
	)
	switch cc.Kind {
	case config.KindCardano:
		tip, err = s.cardanoTip(cc)
	case config.KindEVM:
		tip, err = s.evmTip(cc)
	}
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	tip.Chain, tip.Network = chain, network
	writeJSON(w, http.StatusOK, tip)
}

func (s *Server) cardanoTip(cc config.ChainConfig) (tipResponse, error) {
	if cc.OgmiosURL == "" {
		return tipResponse{}, errUpstreamUnconfigured
	}
	body := `{"jsonrpc":"2.0","method":"queryNetwork/tip","id":1}`
	resp, err := s.client.Post(cc.OgmiosURL, "application/json", strings.NewReader(body))
	if err != nil {
		return tipResponse{}, fmt.Errorf("ogmios: %w", err)
	}
	defer resp.Body.Close()
	var out struct {
		Result struct {
			Slot uint64 `json:"slot"`
			ID   string `json:"id"`
		} `json:"result"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&out); err != nil {
		return tipResponse{}, fmt.Errorf("ogmios decode: %w", err)
	}
	return tipResponse{Height: out.Result.Slot, Hash: out.Result.ID}, nil
}

func (s *Server) evmTip(cc config.ChainConfig) (tipResponse, error) {
	if cc.RPCURL == "" {
		return tipResponse{}, errUpstreamUnconfigured
	}
	body := `{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}`
	resp, err := s.client.Post(cc.RPCURL, "application/json", strings.NewReader(body))
	if err != nil {
		return tipResponse{}, fmt.Errorf("rpc: %w", err)
	}
	defer resp.Body.Close()
	var out struct {
		Result string `json:"result"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&out); err != nil {
		return tipResponse{}, fmt.Errorf("rpc decode: %w", err)
	}
	height, err := strconv.ParseUint(strings.TrimPrefix(out.Result, "0x"), 16, 64)
	if err != nil {
		return tipResponse{}, fmt.Errorf("rpc block number %q: %w", out.Result, err)
	}
	return tipResponse{Height: height}, nil
}

// handleBridgeProxy forwards /v1/bridge/{network}/<rest> to the configured
// Skyline Web API for that network, e.g.
// /v1/bridge/testnet/bridgeTransaction/5 -> {skyline_url}/bridgeTransaction/5.
func (s *Server) handleBridgeProxy(w http.ResponseWriter, r *http.Request) {
	network := r.PathValue("network")
	nc, ok := s.cfg.Networks[network]
	if !ok {
		writeError(w, http.StatusNotFound, "unknown network "+network)
		return
	}
	if nc.SkylineURL == "" {
		writeError(w, http.StatusServiceUnavailable, "skyline upstream not configured for "+network)
		return
	}
	target, err := url.Parse(nc.SkylineURL)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "bad skyline upstream URL")
		return
	}

	prefix := "/v1/bridge/" + network
	proxy := &httputil.ReverseProxy{
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(target)
			pr.Out.URL.Path = strings.TrimPrefix(pr.In.URL.Path, prefix)
			pr.Out.Host = target.Host
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, err error) {
			writeError(w, http.StatusBadGateway, "skyline upstream: "+err.Error())
		},
	}
	proxy.ServeHTTP(w, r)
}

var errUpstreamUnconfigured = errUnconfigured{}

type errUnconfigured struct{}

func (errUnconfigured) Error() string { return "upstream not configured" }

func corsMiddleware(origins []string, next http.Handler) http.Handler {
	allowAll := slices.Contains(origins, "*")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && (allowAll || slices.Contains(origins, origin)) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
		}
		if r.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
			w.Header().Set("Access-Control-Max-Age", "86400")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	var buf bytes.Buffer
	if err := json.NewEncoder(&buf).Encode(v); err != nil {
		http.Error(w, "encode error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write(buf.Bytes())
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
