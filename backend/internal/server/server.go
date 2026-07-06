package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httputil"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/DavidT58/af-wallet/backend/internal/config"
	"github.com/DavidT58/af-wallet/backend/internal/upstream"
)

const Version = "0.0.1"

type Server struct {
	cfg    *config.Config
	client *http.Client
	prices *upstream.CoinGecko
	mux    *http.ServeMux
}

func New(cfg *config.Config) *Server {
	client := &http.Client{Timeout: 15 * time.Second}
	s := &Server{
		cfg:    cfg,
		client: client,
		prices: &upstream.CoinGecko{
			URL:    cfg.Prices.CoinGeckoURL,
			ApexID: cfg.Prices.ApexID,
			EthID:  cfg.Prices.EthID,
			TTL:    time.Duration(cfg.Prices.CacheSeconds) * time.Second,
			Client: client,
		},
		mux: http.NewServeMux(),
	}
	s.mux.HandleFunc("GET /healthz", s.handleHealth)
	s.mux.HandleFunc("GET /v1/prices", s.handlePrices)
	// Chain routes live under /v1/chains/{network}/{chain}/... — a bare
	// /v1/{network}/... would conflict with /v1/bridge/{network}/ in ServeMux.
	chains := "/v1/chains/{network}/{chain}"
	s.mux.HandleFunc("GET "+chains+"/tip", s.handleTip)
	s.mux.HandleFunc("GET "+chains+"/params", s.handleParams)
	s.mux.HandleFunc("GET "+chains+"/tx/{hash}", s.handleTx)
	s.mux.HandleFunc("GET "+chains+"/address/{address}/balance", s.handleBalance)
	s.mux.HandleFunc("GET "+chains+"/address/{address}/utxos", s.handleUTXOs)
	s.mux.HandleFunc("GET "+chains+"/address/{address}/txs", s.handleAddressTxs)
	s.mux.HandleFunc("POST "+chains+"/submit", s.handleSubmit)
	s.mux.HandleFunc("POST "+chains+"/evaluate", s.handleEvaluate)
	s.mux.HandleFunc("POST "+chains+"/rpc", s.handleRPC)
	s.mux.HandleFunc("/v1/bridge/{network}/", s.handleBridgeProxy)
	return s
}

func (s *Server) Handler() http.Handler {
	return corsMiddleware(s.cfg.CORSOrigins, s.mux)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "version": Version})
}

func (s *Server) handlePrices(w http.ResponseWriter, _ *http.Request) {
	prices, err := s.prices.Prices()
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, prices)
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
