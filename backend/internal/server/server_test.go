package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/DavidT58/apex-fusion-wallet/backend/internal/config"
)

func testServer(t *testing.T, cfg *config.Config) *httptest.Server {
	t.Helper()
	ts := httptest.NewServer(New(cfg).Handler())
	t.Cleanup(ts.Close)
	return ts
}

func getJSON(t *testing.T, url string, out any) *http.Response {
	t.Helper()
	resp, err := http.Get(url)
	if err != nil {
		t.Fatalf("GET %s: %v", url, err)
	}
	defer resp.Body.Close()
	if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
		t.Fatalf("decode %s: %v", url, err)
	}
	return resp
}

func TestHealthz(t *testing.T) {
	ts := testServer(t, &config.Config{})
	var out map[string]string
	resp := getJSON(t, ts.URL+"/healthz", &out)
	if resp.StatusCode != http.StatusOK || out["status"] != "ok" {
		t.Fatalf("healthz = %d %v", resp.StatusCode, out)
	}
}

func TestCardanoTip(t *testing.T) {
	ogmios := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"jsonrpc":"2.0","result":{"slot":26075702,"id":"abc123"},"id":1}`))
	}))
	defer ogmios.Close()

	cfg := &config.Config{Networks: map[string]config.NetworkConfig{
		"testnet": {Chains: map[string]config.ChainConfig{
			"vector": {Kind: config.KindCardano, OgmiosURL: ogmios.URL},
		}},
	}}
	ts := testServer(t, cfg)

	var tip struct {
		Chain, Network, Hash string
		Height               uint64
	}
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/vector/tip", &tip)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", resp.StatusCode)
	}
	if tip.Height != 26075702 || tip.Hash != "abc123" || tip.Chain != "vector" {
		t.Fatalf("tip = %+v", tip)
	}
}

func TestEvmTip(t *testing.T) {
	rpc := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"jsonrpc":"2.0","result":"0x1b4","id":1}`))
	}))
	defer rpc.Close()

	cfg := &config.Config{Networks: map[string]config.NetworkConfig{
		"mainnet": {Chains: map[string]config.ChainConfig{
			"base": {Kind: config.KindEVM, RPCURL: rpc.URL},
		}},
	}}
	ts := testServer(t, cfg)

	var tip struct{ Height uint64 }
	getJSON(t, ts.URL+"/v1/chains/mainnet/base/tip", &tip)
	if tip.Height != 436 {
		t.Fatalf("height = %d, want 436", tip.Height)
	}
}

func TestUnknownChainIs404(t *testing.T) {
	ts := testServer(t, &config.Config{})
	resp, err := http.Get(ts.URL + "/v1/chains/mainnet/dogechain/tip")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", resp.StatusCode)
	}
}

func TestBridgeProxyRewritesPath(t *testing.T) {
	var gotPath string
	skyline := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		w.Write([]byte(`{"id":5}`))
	}))
	defer skyline.Close()

	cfg := &config.Config{Networks: map[string]config.NetworkConfig{
		"testnet": {SkylineURL: skyline.URL},
	}}
	ts := testServer(t, cfg)

	var out map[string]any
	getJSON(t, ts.URL+"/v1/bridge/testnet/bridgeTransaction/5", &out)
	if gotPath != "/bridgeTransaction/5" {
		t.Fatalf("proxied path = %q, want /bridgeTransaction/5", gotPath)
	}
}

func TestBridgeProxyUnconfiguredIs503(t *testing.T) {
	cfg := &config.Config{Networks: map[string]config.NetworkConfig{"testnet": {}}}
	ts := testServer(t, cfg)
	resp, err := http.Get(ts.URL + "/v1/bridge/testnet/bridgeTransaction/5")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503", resp.StatusCode)
	}
}

func TestCORSPreflight(t *testing.T) {
	cfg := &config.Config{CORSOrigins: []string{"*"}}
	ts := testServer(t, cfg)
	req, _ := http.NewRequest(http.MethodOptions, ts.URL+"/healthz", nil)
	req.Header.Set("Origin", "https://wallet.example")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("preflight status = %d", resp.StatusCode)
	}
	if got := resp.Header.Get("Access-Control-Allow-Origin"); got != "https://wallet.example" {
		t.Fatalf("allow-origin = %q", got)
	}
}
