package server

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/DavidT58/af-wallet/backend/internal/config"
)

// chainCfg builds a config with a single chain at testnet/{chain}.
func chainCfg(chain string, cc config.ChainConfig) *config.Config {
	return &config.Config{Networks: map[string]config.NetworkConfig{
		"testnet": {Chains: map[string]config.ChainConfig{chain: cc}},
	}}
}

// jsonrpcMock serves canned JSON-RPC responses keyed by method. Values are
// response fragments like `"result":{...}` or `"error":{...}`.
func jsonrpcMock(t *testing.T, responses map[string]string) *httptest.Server {
	t.Helper()
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Method string `json:"method"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Errorf("bad rpc body: %v", err)
		}
		fragment, ok := responses[req.Method]
		if !ok {
			t.Errorf("unexpected rpc method %q", req.Method)
			fragment = `"error":{"code":-1,"message":"unexpected method"}`
		}
		fmt.Fprintf(w, `{"jsonrpc":"2.0","id":1,%s}`, fragment)
	}))
	t.Cleanup(ts.Close)
	return ts
}

func postJSON(t *testing.T, url, body string, out any) *http.Response {
	t.Helper()
	resp, err := http.Post(url, "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatalf("POST %s: %v", url, err)
	}
	defer resp.Body.Close()
	if out != nil {
		if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
			t.Fatalf("decode %s: %v", url, err)
		}
	}
	return resp
}

type assetOut struct {
	Unit     string `json:"unit"`
	Quantity string `json:"quantity"`
}

func TestCardanoBalance(t *testing.T) {
	// Lovelace of 2^64 exceeds uint64/float64: must survive as a string.
	og := jsonrpcMock(t, map[string]string{
		"queryLedgerState/utxo": `"result":[
			{"transaction":{"id":"t1"},"index":0,"address":"addr1x","value":{"ada":{"lovelace":18446744073709551616},"p1":{"aabb":5}}},
			{"transaction":{"id":"t2"},"index":1,"address":"addr1x","value":{"ada":{"lovelace":1000},"p1":{"aabb":7},"p2":{"cc":3}}}
		]`,
	})
	ts := testServer(t, chainCfg("vector", config.ChainConfig{Kind: config.KindCardano, OgmiosURL: og.URL}))

	var out struct {
		Native string     `json:"native"`
		Assets []assetOut `json:"assets"`
	}
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/vector/address/addr1x/balance", &out)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", resp.StatusCode)
	}
	if out.Native != "18446744073709552616" {
		t.Errorf("native = %q, want 18446744073709552616", out.Native)
	}
	want := []assetOut{{"p1.aabb", "12"}, {"p2.cc", "3"}}
	if !reflect.DeepEqual(out.Assets, want) {
		t.Errorf("assets = %+v, want %+v", out.Assets, want)
	}
}

func TestEvmBalance(t *testing.T) {
	rpc := jsonrpcMock(t, map[string]string{"eth_getBalance": `"result":"0x1bc16d674ec80000"`})
	ts := testServer(t, chainCfg("base", config.ChainConfig{Kind: config.KindEVM, RPCURL: rpc.URL}))

	resp, err := http.Get(ts.URL + "/v1/chains/testnet/base/address/0xabc/balance")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d: %s", resp.StatusCode, body)
	}
	if !strings.Contains(string(body), `"native":"2000000000000000000"`) ||
		!strings.Contains(string(body), `"assets":[]`) {
		t.Errorf("body = %s", body)
	}
}

func TestBalanceUnconfiguredIs503(t *testing.T) {
	ts := testServer(t, chainCfg("prime", config.ChainConfig{Kind: config.KindCardano}))
	resp, err := http.Get(ts.URL + "/v1/chains/testnet/prime/address/addr1x/balance")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503", resp.StatusCode)
	}
}

func TestCardanoUTXOs(t *testing.T) {
	og := jsonrpcMock(t, map[string]string{
		"queryLedgerState/utxo": `"result":[{
			"transaction":{"id":"deadbeef"},"index":2,"address":"addr1x",
			"value":{"ada":{"lovelace":42},"p1":{"aabb":5}},
			"datumHash":"dh","datum":"d0","script":{"language":"plutus:v2","cbor":"49480100002221200101"}
		}]`,
	})
	ts := testServer(t, chainCfg("vector", config.ChainConfig{Kind: config.KindCardano, OgmiosURL: og.URL}))

	var out []map[string]any
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/vector/address/addr1x/utxos", &out)
	if resp.StatusCode != http.StatusOK || len(out) != 1 {
		t.Fatalf("status = %d, utxos = %v", resp.StatusCode, out)
	}
	u := out[0]
	if u["txHash"] != "deadbeef" || u["index"] != float64(2) || u["address"] != "addr1x" ||
		u["datumHash"] != "dh" || u["datum"] != "d0" {
		t.Errorf("utxo = %v", u)
	}
	value := u["value"].(map[string]any)
	if value["native"] != "42" {
		t.Errorf("value = %v", value)
	}
	script := u["scriptRef"].(map[string]any)
	if script["language"] != "plutus:v2" {
		t.Errorf("scriptRef = %v", script)
	}
}

func TestUTXOsOnEvmIs400(t *testing.T) {
	ts := testServer(t, chainCfg("base", config.ChainConfig{Kind: config.KindEVM, RPCURL: "http://unused"}))
	resp, err := http.Get(ts.URL + "/v1/chains/testnet/base/address/0xabc/utxos")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", resp.StatusCode)
	}
}

func TestCardanoParams(t *testing.T) {
	og := jsonrpcMock(t, map[string]string{
		"queryLedgerState/protocolParameters": `"result":{"minFeeCoefficient":44,"maxBlockBodySize":{"bytes":90112}}`,
	})
	ts := testServer(t, chainCfg("vector", config.ChainConfig{Kind: config.KindCardano, OgmiosURL: og.URL}))

	var out map[string]map[string]any
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/vector/params", &out)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", resp.StatusCode)
	}
	// The Ogmios result must come through verbatim under "cardano".
	if out["cardano"]["minFeeCoefficient"] != float64(44) {
		t.Errorf("params = %v", out)
	}
}

// bfChain builds a blockfrost-only cardano chain (no Ogmios) at testnet/prime.
func bfChain(indexerURL string) *config.Config {
	return chainCfg("prime", config.ChainConfig{
		Kind: config.KindCardano, IndexerKind: config.IndexerBlockfrost, IndexerURL: indexerURL,
	})
}

func TestBlockfrostOnlyTip(t *testing.T) {
	bf := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/blocks/latest" {
			t.Errorf("path = %q", r.URL.Path)
		}
		w.Write([]byte(`{"hash":"h1","slot":123456,"height":7890,"epoch":12}`))
	}))
	defer bf.Close()
	ts := testServer(t, bfChain(bf.URL))

	var out struct {
		Height uint64 `json:"height"`
		Hash   string `json:"hash"`
	}
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/prime/tip", &out)
	// height carries the absolute slot, matching the Ogmios tip contract.
	if resp.StatusCode != http.StatusOK || out.Height != 123456 || out.Hash != "h1" {
		t.Fatalf("tip = %d %+v", resp.StatusCode, out)
	}
}

func TestBlockfrostOnlyBalance(t *testing.T) {
	policy := strings.Repeat("cd", 28) // 56 hex chars
	bf := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/addresses/addr_test1used":
			fmt.Fprintf(w, `{"address":"addr_test1used","amount":[
				{"unit":"lovelace","quantity":"42000000"},
				{"unit":"%s746f6b","quantity":"9"}]}`, policy)
		case "/addresses/addr1wrongnet":
			w.WriteHeader(http.StatusBadRequest)
			w.Write([]byte(`{"status_code":400,"error":"Bad Request","message":"Invalid address for this network or malformed address format."}`))
		default:
			w.WriteHeader(http.StatusNotFound)
			w.Write([]byte(`{"status_code":404,"error":"Not Found"}`))
		}
	}))
	defer bf.Close()
	ts := testServer(t, bfChain(bf.URL))

	var out struct {
		Native string     `json:"native"`
		Assets []assetOut `json:"assets"`
	}
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/prime/address/addr_test1used/balance", &out)
	if resp.StatusCode != http.StatusOK || out.Native != "42000000" {
		t.Fatalf("balance = %d %+v", resp.StatusCode, out)
	}
	// The concatenated unit must come back as "<policy>.<nameHex>".
	if len(out.Assets) != 1 || out.Assets[0].Unit != policy+".746f6b" || out.Assets[0].Quantity != "9" {
		t.Errorf("assets = %+v", out.Assets)
	}

	// A never-used address 404s upstream: an empty balance, not an error.
	resp, err := http.Get(ts.URL + "/v1/chains/testnet/prime/address/addr_test1fresh/balance")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK || strings.TrimSpace(string(body)) != `{"native":"0","assets":[]}` {
		t.Fatalf("fresh balance = %d %s", resp.StatusCode, body)
	}

	// A Blockfrost 400 (malformed / wrong-network address) is the client's
	// fault: 400 through the gateway, not 502.
	var bad map[string]string
	respBad := getJSON(t, ts.URL+"/v1/chains/testnet/prime/address/addr1wrongnet/balance", &bad)
	if respBad.StatusCode != http.StatusBadRequest || !strings.Contains(bad["error"], "Invalid address") {
		t.Fatalf("wrong-net balance = %d %v", respBad.StatusCode, bad)
	}
}

func TestBlockfrostOnlyUTXOs(t *testing.T) {
	policy := strings.Repeat("ef", 28)
	bf := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/addresses/addr_test1fresh/utxos" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if r.URL.Path != "/addresses/addr_test1used/utxos" {
			t.Errorf("path = %q", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
			return
		}
		q := r.URL.Query()
		if q.Get("count") != "100" {
			t.Errorf("count = %q", q.Get("count"))
		}
		switch q.Get("page") {
		case "1": // a full page: the server must fetch page 2
			items := make([]string, 100)
			for i := range items {
				items[i] = fmt.Sprintf(`{"tx_hash":"t%d","output_index":%d,"address":"addr_test1used","amount":[{"unit":"lovelace","quantity":"1000000"}]}`, i, i)
			}
			fmt.Fprintf(w, "[%s]", strings.Join(items, ","))
		case "2":
			fmt.Fprintf(w, `[{"tx_hash":"tlast","output_index":1,"address":"addr_test1used",
				"amount":[{"unit":"lovelace","quantity":"5"},{"unit":"%s6e66","quantity":"2"}],
				"data_hash":"dh1","inline_datum":"d879","reference_script_hash":"rs1"}]`, policy)
		default:
			t.Errorf("page = %q", q.Get("page"))
			w.Write([]byte(`[]`))
		}
	}))
	defer bf.Close()
	ts := testServer(t, bfChain(bf.URL))

	var out []map[string]any
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/prime/address/addr_test1used/utxos", &out)
	if resp.StatusCode != http.StatusOK || len(out) != 101 {
		t.Fatalf("status = %d, utxos = %d", resp.StatusCode, len(out))
	}
	if out[0]["txHash"] != "t0" || out[99]["txHash"] != "t99" {
		t.Errorf("page 1 = %v ... %v", out[0], out[99])
	}
	last := out[100]
	if last["txHash"] != "tlast" || last["index"] != float64(1) || last["address"] != "addr_test1used" ||
		last["datumHash"] != "dh1" || last["datum"] != "d879" || last["scriptRef"] != "rs1" {
		t.Errorf("utxo = %v", last)
	}
	value := last["value"].(map[string]any)
	assets := value["assets"].([]any)
	if value["native"] != "5" || len(assets) != 1 ||
		assets[0].(map[string]any)["unit"] != policy+".6e66" {
		t.Errorf("value = %v", value)
	}

	// Fresh address: upstream 404 must surface as an empty list.
	respFresh, err := http.Get(ts.URL + "/v1/chains/testnet/prime/address/addr_test1fresh/utxos")
	if err != nil {
		t.Fatal(err)
	}
	defer respFresh.Body.Close()
	body, _ := io.ReadAll(respFresh.Body)
	if respFresh.StatusCode != http.StatusOK || strings.TrimSpace(string(body)) != `[]` {
		t.Fatalf("fresh utxos = %d %s", respFresh.StatusCode, body)
	}
}

func TestBlockfrostOnlyParams(t *testing.T) {
	bf := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/epochs/latest/parameters" {
			t.Errorf("path = %q", r.URL.Path)
		}
		w.Write([]byte(`{"epoch":12,"min_fee_a":44,"min_fee_b":155381,"coins_per_utxo_size":"4310"}`))
	}))
	defer bf.Close()
	ts := testServer(t, bfChain(bf.URL))

	var out map[string]map[string]any
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/prime/params", &out)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", resp.StatusCode)
	}
	// The Blockfrost result must come through verbatim under "cardanoBf".
	if _, hasOgmios := out["cardano"]; hasOgmios {
		t.Errorf("params = %v, want cardanoBf variant only", out)
	}
	if out["cardanoBf"]["min_fee_a"] != float64(44) || out["cardanoBf"]["coins_per_utxo_size"] != "4310" {
		t.Errorf("params = %v", out)
	}
}

func TestBlockfrostOnlyEvaluateIs503(t *testing.T) {
	ts := testServer(t, bfChain("http://unused"))
	var out map[string]string
	resp := postJSON(t, ts.URL+"/v1/chains/testnet/prime/evaluate", `{"tx":"84a100"}`, &out)
	if resp.StatusCode != http.StatusServiceUnavailable || out["error"] != "evaluate requires an ogmios upstream" {
		t.Fatalf("evaluate = %d %v", resp.StatusCode, out)
	}
}

func TestEvmParams(t *testing.T) {
	rpc := jsonrpcMock(t, map[string]string{
		"eth_chainId":  `"result":"0x236e"`,
		"eth_gasPrice": `"result":"0x3b9aca00"`,
	})
	ts := testServer(t, chainCfg("nexus", config.ChainConfig{Kind: config.KindEVM, RPCURL: rpc.URL}))

	var out struct {
		EVM struct {
			ChainID  uint64 `json:"chainId"`
			GasPrice string `json:"gasPrice"`
		} `json:"evm"`
	}
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/nexus/params", &out)
	if resp.StatusCode != http.StatusOK || out.EVM.ChainID != 9070 || out.EVM.GasPrice != "1000000000" {
		t.Fatalf("params = %d %+v", resp.StatusCode, out)
	}
}

func TestSubmitCardanoViaOgmios(t *testing.T) {
	og := jsonrpcMock(t, map[string]string{
		"submitTransaction": `"result":{"transaction":{"id":"cafe01"}}`,
	})
	ts := testServer(t, chainCfg("vector", config.ChainConfig{Kind: config.KindCardano, OgmiosURL: og.URL}))

	var out map[string]string
	resp := postJSON(t, ts.URL+"/v1/chains/testnet/vector/submit", `{"tx":"84a100"}`, &out)
	if resp.StatusCode != http.StatusOK || out["txHash"] != "cafe01" {
		t.Fatalf("submit = %d %v", resp.StatusCode, out)
	}
}

func TestSubmitCardanoViaSubmitURL(t *testing.T) {
	var gotContentType string
	var gotBody []byte
	submit := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotContentType = r.Header.Get("Content-Type")
		gotBody, _ = io.ReadAll(r.Body)
		w.WriteHeader(http.StatusAccepted)
		w.Write([]byte(`"beef02"`))
	}))
	defer submit.Close()
	ts := testServer(t, chainCfg("vector", config.ChainConfig{Kind: config.KindCardano, SubmitURL: submit.URL}))

	var out map[string]string
	resp := postJSON(t, ts.URL+"/v1/chains/testnet/vector/submit", `{"tx":"84a100"}`, &out)
	if resp.StatusCode != http.StatusOK || out["txHash"] != "beef02" {
		t.Fatalf("submit = %d %v", resp.StatusCode, out)
	}
	if gotContentType != "application/cbor" {
		t.Errorf("content-type = %q", gotContentType)
	}
	if string(gotBody) != "\x84\xa1\x00" { // raw CBOR bytes, not hex text
		t.Errorf("body = %x", gotBody)
	}
}

// TestSubmitCBORResponseParsing covers both response shapes seen at raw-CBOR
// submit endpoints: Blockfrost's JSON-quoted tx-hash string and a plain
// unquoted hash (with trailing newline) from bare submit-api deployments.
func TestSubmitCBORResponseParsing(t *testing.T) {
	cases := []struct {
		name, response string
	}{
		{"blockfrost json string", "\"beef03\""},
		{"plain text with newline", "beef03\n"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			submit := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Write([]byte(tc.response))
			}))
			defer submit.Close()
			ts := testServer(t, chainCfg("prime", config.ChainConfig{Kind: config.KindCardano, SubmitURL: submit.URL}))

			var out map[string]string
			resp := postJSON(t, ts.URL+"/v1/chains/testnet/prime/submit", `{"tx":"84a100"}`, &out)
			if resp.StatusCode != http.StatusOK || out["txHash"] != "beef03" {
				t.Fatalf("submit = %d %v", resp.StatusCode, out)
			}
		})
	}
}

func TestSubmitEvm(t *testing.T) {
	rpc := jsonrpcMock(t, map[string]string{"eth_sendRawTransaction": `"result":"0xhash1"`})
	ts := testServer(t, chainCfg("base", config.ChainConfig{Kind: config.KindEVM, RPCURL: rpc.URL}))

	var out map[string]string
	resp := postJSON(t, ts.URL+"/v1/chains/testnet/base/submit", `{"tx":"0x02f870"}`, &out)
	if resp.StatusCode != http.StatusOK || out["txHash"] != "0xhash1" {
		t.Fatalf("submit = %d %v", resp.StatusCode, out)
	}
}

func TestSubmitMissingTxIs400(t *testing.T) {
	ts := testServer(t, chainCfg("vector", config.ChainConfig{Kind: config.KindCardano, OgmiosURL: "http://unused"}))
	resp := postJSON(t, ts.URL+"/v1/chains/testnet/vector/submit", `{}`, nil)
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", resp.StatusCode)
	}
}

func TestSubmitRejectedByNodeIs400(t *testing.T) {
	og := jsonrpcMock(t, map[string]string{
		"submitTransaction": `"error":{"code":3005,"message":"ValueNotConserved"}`,
	})
	ts := testServer(t, chainCfg("vector", config.ChainConfig{Kind: config.KindCardano, OgmiosURL: og.URL}))

	var out map[string]string
	resp := postJSON(t, ts.URL+"/v1/chains/testnet/vector/submit", `{"tx":"84a100"}`, &out)
	if resp.StatusCode != http.StatusBadRequest || !strings.Contains(out["error"], "ValueNotConserved") {
		t.Fatalf("submit = %d %v", resp.StatusCode, out)
	}
}

func TestEvaluateCardano(t *testing.T) {
	og := jsonrpcMock(t, map[string]string{
		"evaluateTransaction": `"result":[{"validator":{"index":0,"purpose":"spend"},"budget":{"memory":100,"cpu":200}}]`,
	})
	ts := testServer(t, chainCfg("vector", config.ChainConfig{Kind: config.KindCardano, OgmiosURL: og.URL}))

	var out []map[string]any
	resp := postJSON(t, ts.URL+"/v1/chains/testnet/vector/evaluate", `{"tx":"84a100"}`, &out)
	if resp.StatusCode != http.StatusOK || len(out) != 1 {
		t.Fatalf("evaluate = %d %v", resp.StatusCode, out)
	}
	if out[0]["budget"].(map[string]any)["memory"] != float64(100) {
		t.Errorf("result = %v", out)
	}
}

func TestEvaluateOnEvmIs400(t *testing.T) {
	ts := testServer(t, chainCfg("base", config.ChainConfig{Kind: config.KindEVM, RPCURL: "http://unused"}))
	resp := postJSON(t, ts.URL+"/v1/chains/testnet/base/evaluate", `{"tx":"84a100"}`, nil)
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", resp.StatusCode)
	}
}

func TestEvmTxLookup(t *testing.T) {
	cases := []struct {
		name    string
		receipt string
		want    string
	}{
		{"confirmed", `"result":{"blockNumber":"0x10","status":"0x1"}`, `{"found":true,"height":16}`},
		{"pending", `"result":null`, `{"found":false}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rpc := jsonrpcMock(t, map[string]string{"eth_getTransactionReceipt": tc.receipt})
			ts := testServer(t, chainCfg("base", config.ChainConfig{Kind: config.KindEVM, RPCURL: rpc.URL}))
			resp, err := http.Get(ts.URL + "/v1/chains/testnet/base/tx/0xabc")
			if err != nil {
				t.Fatal(err)
			}
			defer resp.Body.Close()
			body, _ := io.ReadAll(resp.Body)
			if resp.StatusCode != http.StatusOK || strings.TrimSpace(string(body)) != tc.want {
				t.Fatalf("lookup = %d %s, want %s", resp.StatusCode, body, tc.want)
			}
		})
	}
}

func TestCardanoTxLookupBlockfrost(t *testing.T) {
	bf := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/txs/abc123" {
			w.Write([]byte(`{"hash":"abc123","block_height":9000,"block_time":1700000000}`))
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer bf.Close()
	ts := testServer(t, chainCfg("vector", config.ChainConfig{
		Kind: config.KindCardano, IndexerKind: config.IndexerBlockfrost, IndexerURL: bf.URL,
	}))

	var found struct {
		Found  bool   `json:"found"`
		Height uint64 `json:"height"`
	}
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/vector/tx/abc123", &found)
	if resp.StatusCode != http.StatusOK || !found.Found || found.Height != 9000 {
		t.Fatalf("lookup = %d %+v", resp.StatusCode, found)
	}

	var missing struct {
		Found bool `json:"found"`
	}
	resp = getJSON(t, ts.URL+"/v1/chains/testnet/vector/tx/nope", &missing)
	if resp.StatusCode != http.StatusOK || missing.Found {
		t.Fatalf("missing lookup = %d %+v", resp.StatusCode, missing)
	}
}

func TestAddressTxsBlockfrost(t *testing.T) {
	policy := strings.Repeat("ab", 28) // 56 hex chars
	bf := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/addresses/addr1x/transactions":
			if q := r.URL.RawQuery; q != "page=1&count=25&order=desc" {
				t.Errorf("query = %q", q)
			}
			w.Write([]byte(`[{"tx_hash":"t1","block_height":5,"block_time":100},{"tx_hash":"t2","block_height":4,"block_time":90}]`))
		case "/txs/t1/utxos":
			fmt.Fprintf(w, `{"inputs":[{"address":"addr1in","amount":[{"unit":"lovelace","quantity":"1000000"},{"unit":"%s746f6b656e","quantity":"7"}]}],
				"outputs":[{"address":"addr1out","amount":[{"unit":"lovelace","quantity":"828000"}]},
				{"address":"addr1coll","amount":[{"unit":"lovelace","quantity":"1"}],"collateral":true}]}`, policy)
		case "/txs/t2/utxos":
			w.Write([]byte(`{"inputs":[{"address":"addr1in2","amount":[{"unit":"lovelace","quantity":"5"}]}],"outputs":[]}`))
		default:
			t.Errorf("unexpected path %q", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer bf.Close()
	ts := testServer(t, chainCfg("vector", config.ChainConfig{
		Kind: config.KindCardano, IndexerKind: config.IndexerBlockfrost, IndexerURL: bf.URL,
	}))

	var out struct {
		Items []struct {
			Hash      string `json:"hash"`
			Height    uint64 `json:"height"`
			Timestamp int64  `json:"timestamp"`
			Inputs    []struct {
				Address string     `json:"address"`
				Native  string     `json:"native"`
				Assets  []assetOut `json:"assets"`
			} `json:"inputs"`
			Outputs []struct {
				Address string `json:"address"`
				Native  string `json:"native"`
			} `json:"outputs"`
		} `json:"items"`
		Page int `json:"page"`
	}
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/vector/address/addr1x/txs", &out)
	if resp.StatusCode != http.StatusOK || out.Page != 1 || len(out.Items) != 2 {
		t.Fatalf("txs = %d %+v", resp.StatusCode, out)
	}
	t1 := out.Items[0]
	if t1.Hash != "t1" || t1.Height != 5 || t1.Timestamp != 100 {
		t.Errorf("t1 = %+v", t1)
	}
	if len(t1.Inputs) != 1 || t1.Inputs[0].Native != "1000000" ||
		t1.Inputs[0].Assets[0].Unit != policy+".746f6b656e" {
		t.Errorf("t1 inputs = %+v", t1.Inputs)
	}
	if len(t1.Outputs) != 1 || t1.Outputs[0].Address != "addr1out" { // collateral output dropped
		t.Errorf("t1 outputs = %+v", t1.Outputs)
	}
	if out.Items[1].Hash != "t2" {
		t.Errorf("order not preserved: %+v", out.Items)
	}
}

func TestAddressTxsKoios(t *testing.T) {
	koios := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		switch r.URL.Path {
		case "/api/v1/address_txs":
			if q := r.URL.RawQuery; !strings.Contains(q, "offset=25") || !strings.Contains(q, "limit=25") {
				t.Errorf("query = %q", q)
			}
			if !strings.Contains(string(body), `"_addresses":["addr1x"]`) {
				t.Errorf("body = %s", body)
			}
			w.Write([]byte(`[{"tx_hash":"k1","block_height":7}]`))
		case "/api/v1/tx_info":
			if !strings.Contains(string(body), `"_tx_hashes":["k1"]`) {
				t.Errorf("body = %s", body)
			}
			w.Write([]byte(`[{"tx_hash":"k1","block_height":7,"tx_timestamp":1700000001,"fee":"172000",
				"inputs":[{"payment_addr":{"bech32":"addr1in"},"value":"1000000","asset_list":[]}],
				"outputs":[{"payment_addr":{"bech32":"addr1out"},"value":"828000","asset_list":[{"policy_id":"pp","asset_name":"aa","quantity":"2"}]}]}]`))
		default:
			t.Errorf("unexpected path %q", r.URL.Path)
		}
	}))
	defer koios.Close()
	ts := testServer(t, chainCfg("vector", config.ChainConfig{
		Kind: config.KindCardano, IndexerKind: config.IndexerKoios, IndexerURL: koios.URL,
	}))

	var out struct {
		Items []struct {
			Hash      string `json:"hash"`
			Height    uint64 `json:"height"`
			Timestamp int64  `json:"timestamp"`
			Fee       string `json:"fee"`
			Inputs    []struct {
				Address string `json:"address"`
				Native  string `json:"native"`
			} `json:"inputs"`
			Outputs []struct {
				Address string     `json:"address"`
				Native  string     `json:"native"`
				Assets  []assetOut `json:"assets"`
			} `json:"outputs"`
		} `json:"items"`
		Page int `json:"page"`
	}
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/vector/address/addr1x/txs?page=2&count=25", &out)
	if resp.StatusCode != http.StatusOK || out.Page != 2 || len(out.Items) != 1 {
		t.Fatalf("txs = %d %+v", resp.StatusCode, out)
	}
	tx := out.Items[0]
	if tx.Hash != "k1" || tx.Height != 7 || tx.Timestamp != 1700000001 || tx.Fee != "172000" {
		t.Errorf("tx = %+v", tx)
	}
	if len(tx.Inputs) != 1 || tx.Inputs[0].Address != "addr1in" || tx.Inputs[0].Native != "1000000" {
		t.Errorf("inputs = %+v", tx.Inputs)
	}
	if len(tx.Outputs) != 1 || tx.Outputs[0].Assets[0].Unit != "pp.aa" || tx.Outputs[0].Assets[0].Quantity != "2" {
		t.Errorf("outputs = %+v", tx.Outputs)
	}
}

func TestAddressTxsEtherscan(t *testing.T) {
	explorer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Get("module") != "account" || q.Get("action") != "txlist" || q.Get("address") != "0xabc" ||
			q.Get("page") != "1" || q.Get("offset") != "25" || q.Get("sort") != "desc" {
			t.Errorf("query = %q", r.URL.RawQuery)
		}
		w.Write([]byte(`{"status":"1","message":"OK","result":[
			{"blockNumber":"123","timeStamp":"1700000002","hash":"0xh1","from":"0xf","to":"0xt",
			 "value":"1000000000000000000","gasPrice":"1000000000","gasUsed":"21000"}]}`))
	}))
	defer explorer.Close()
	ts := testServer(t, chainCfg("nexus", config.ChainConfig{Kind: config.KindEVM, ExplorerAPIURL: explorer.URL}))

	var out struct {
		Items []struct {
			Hash      string `json:"hash"`
			Height    uint64 `json:"height"`
			Timestamp int64  `json:"timestamp"`
			Fee       string `json:"fee"`
			Inputs    []struct{ Address, Native string }
			Outputs   []struct{ Address, Native string }
		} `json:"items"`
	}
	resp := getJSON(t, ts.URL+"/v1/chains/testnet/nexus/address/0xabc/txs", &out)
	if resp.StatusCode != http.StatusOK || len(out.Items) != 1 {
		t.Fatalf("txs = %d %+v", resp.StatusCode, out)
	}
	tx := out.Items[0]
	if tx.Hash != "0xh1" || tx.Height != 123 || tx.Timestamp != 1700000002 || tx.Fee != "21000000000000" {
		t.Errorf("tx = %+v", tx)
	}
	if tx.Inputs[0].Address != "0xf" || tx.Outputs[0].Address != "0xt" ||
		tx.Inputs[0].Native != "1000000000000000000" {
		t.Errorf("io = %+v", tx)
	}
}

func TestAddressTxsUnconfiguredIs501(t *testing.T) {
	cases := []struct {
		name string
		cc   config.ChainConfig
	}{
		{"cardano without indexer", config.ChainConfig{Kind: config.KindCardano, OgmiosURL: "http://unused"}},
		{"evm without explorer", config.ChainConfig{Kind: config.KindEVM, RPCURL: "http://unused"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ts := testServer(t, chainCfg("prime", tc.cc))
			var out map[string]string
			resp := getJSON(t, ts.URL+"/v1/chains/testnet/prime/address/a1/txs", &out)
			if resp.StatusCode != http.StatusNotImplemented || out["error"] != "history not available for this chain" {
				t.Fatalf("txs = %d %v", resp.StatusCode, out)
			}
		})
	}
}

func TestRPCPassthrough(t *testing.T) {
	var gotBody []byte
	rpc := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotBody, _ = io.ReadAll(r.Body)
		w.Write([]byte(`{"jsonrpc":"2.0","id":7,"result":"0x2105"}`))
	}))
	defer rpc.Close()
	ts := testServer(t, chainCfg("base", config.ChainConfig{Kind: config.KindEVM, RPCURL: rpc.URL}))

	reqBody := `{"jsonrpc":"2.0","id":7,"method":"eth_chainId","params":[]}`
	resp, err := http.Post(ts.URL+"/v1/chains/testnet/base/rpc", "application/json", strings.NewReader(reqBody))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK || string(body) != `{"jsonrpc":"2.0","id":7,"result":"0x2105"}` {
		t.Fatalf("rpc = %d %s", resp.StatusCode, body)
	}
	if string(gotBody) != reqBody { // forwarded verbatim
		t.Errorf("upstream body = %s", gotBody)
	}
}

func TestRPCRejections(t *testing.T) {
	rpc := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("upstream must not be called for rejected requests")
	}))
	defer rpc.Close()
	cfg := &config.Config{Networks: map[string]config.NetworkConfig{
		"testnet": {Chains: map[string]config.ChainConfig{
			"base":   {Kind: config.KindEVM, RPCURL: rpc.URL},
			"vector": {Kind: config.KindCardano, OgmiosURL: "http://unused"},
		}},
	}}
	ts := testServer(t, cfg)

	cases := []struct {
		name   string
		chain  string
		body   string
		status int
	}{
		{"non-whitelisted method", "base", `{"jsonrpc":"2.0","id":1,"method":"eth_getLogs","params":[]}`, http.StatusForbidden},
		{"batch request", "base", ` [{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}]`, http.StatusForbidden},
		{"invalid json", "base", `{`, http.StatusBadRequest},
		{"cardano chain", "vector", `{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}`, http.StatusBadRequest},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			resp := postJSON(t, ts.URL+"/v1/chains/testnet/"+tc.chain+"/rpc", tc.body, nil)
			if resp.StatusCode != tc.status {
				t.Fatalf("status = %d, want %d", resp.StatusCode, tc.status)
			}
		})
	}
}
