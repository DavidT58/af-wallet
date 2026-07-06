package server

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/DavidT58/af-wallet/backend/internal/config"
)

type pricesOut struct {
	Apex struct {
		USD float64 `json:"usd"`
	} `json:"apex"`
	Eth struct {
		USD float64 `json:"usd"`
	} `json:"eth"`
}

func TestPricesAndCaching(t *testing.T) {
	var hits int
	cg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		if r.URL.Path != "/api/v3/simple/price" {
			t.Errorf("path = %q", r.URL.Path)
		}
		if ids := r.URL.Query().Get("ids"); ids != "apex-4,ethereum" {
			t.Errorf("ids = %q", ids)
		}
		w.Write([]byte(`{"apex-4":{"usd":0.042},"ethereum":{"usd":3100.5}}`))
	}))
	defer cg.Close()
	cfg := &config.Config{Prices: config.PricesConfig{
		CoinGeckoURL: cg.URL, ApexID: "apex-4", EthID: "ethereum", CacheSeconds: 60,
	}}
	ts := testServer(t, cfg)

	var out pricesOut
	resp := getJSON(t, ts.URL+"/v1/prices", &out)
	if resp.StatusCode != http.StatusOK || out.Apex.USD != 0.042 || out.Eth.USD != 3100.5 {
		t.Fatalf("prices = %d %+v", resp.StatusCode, out)
	}
	// A second request within the TTL is served from cache.
	getJSON(t, ts.URL+"/v1/prices", &out)
	if hits != 1 {
		t.Errorf("upstream hits = %d, want 1", hits)
	}
}

func TestPricesServesStaleOnUpstreamError(t *testing.T) {
	var hits int
	cg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		if hits > 1 {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		w.Write([]byte(`{"apex-4":{"usd":0.042},"ethereum":{"usd":3100.5}}`))
	}))
	defer cg.Close()
	// CacheSeconds 0 leaves the TTL at zero, so every request refetches;
	// the second fetch fails and the warm cache must be served instead.
	cfg := &config.Config{Prices: config.PricesConfig{
		CoinGeckoURL: cg.URL, ApexID: "apex-4", EthID: "ethereum",
	}}
	ts := testServer(t, cfg)

	var out pricesOut
	getJSON(t, ts.URL+"/v1/prices", &out)
	resp := getJSON(t, ts.URL+"/v1/prices", &out)
	if resp.StatusCode != http.StatusOK || out.Apex.USD != 0.042 {
		t.Fatalf("stale serve = %d %+v", resp.StatusCode, out)
	}
	if hits != 2 {
		t.Errorf("upstream hits = %d, want 2", hits)
	}
}

func TestPricesColdCacheUpstreamErrorIs502(t *testing.T) {
	cg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer cg.Close()
	cfg := &config.Config{Prices: config.PricesConfig{
		CoinGeckoURL: cg.URL, ApexID: "apex-4", EthID: "ethereum", CacheSeconds: 60,
	}}
	ts := testServer(t, cfg)
	resp, err := http.Get(ts.URL + "/v1/prices")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusBadGateway {
		t.Fatalf("status = %d, want 502", resp.StatusCode)
	}
}
