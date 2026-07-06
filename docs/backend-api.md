# walletd HTTP API (v1)

The single data plane for the wallet clients. All responses are JSON.
Errors: `{"error": "<message>"}` with an appropriate 4xx/5xx status.
Path params: `{network}` ∈ `mainnet|testnet`; `{chain}` ∈ `prime|vector|nexus|base`.
Unknown network/chain → 404. Configured chain with an empty upstream URL → 503.
All numeric amounts are **strings** in the chain's smallest unit (lovelace / wei)
unless noted — they exceed float64/JS-number range.

## Health
- `GET /healthz` → `{"status":"ok","version":"..."}`

## Chain data — `/v1/chains/{network}/{chain}/...`

**Blockfrost-only mode** (cardano-kind): when a chain has an empty `ogmios_url`
but `indexer_kind: blockfrost` with `indexer_url` set (Prime testnet), `tip`,
`balance`, `utxos` and `params` are served from the Blockfrost-compatible
indexer instead of Ogmios; `evaluate` → 503
`{"error":"evaluate requires an ogmios upstream"}`. Response shapes are
identical except where noted below. Blockfrost 404s for a never-used address —
that maps to an empty balance / empty utxo list (200), never an error.

- `GET .../tip`
  → `{chain, network, height, hash?}` (height = absolute slot for cardano-kind, block number for evm-kind)
  - blockfrost-only mode: `GET {indexer_url}/blocks/latest`; height = `slot`, hash = `hash`.

- `GET .../address/{address}/balance`
  - cardano-kind: aggregate the address's UTxOs via Ogmios `queryLedgerState/utxo` `{"params":{"addresses":[addr]}}` →
    `{"native":"<lovelace>", "assets":[{"unit":"<policyHex>.<assetNameHex>","quantity":"..."}]}`
  - blockfrost-only mode: flatten `GET {indexer_url}/addresses/{addr}` `amount[]`;
    unit `lovelace` → native, otherwise Blockfrost's concatenated `<policyHex><assetNameHex>`
    unit is split into `<policyHex>.<assetNameHex>` (policy = first 56 hex chars).
    Upstream 404 (never-used address) → `{"native":"0","assets":[]}`.
  - evm-kind: `eth_getBalance(addr, "latest")` → `{"native":"<wei>", "assets":[]}`

- `GET .../address/{address}/utxos` (cardano-kind only; 400 for evm)
  → `[{"txHash","index","address","value":{"native":"...","assets":[...]},"datumHash"?,"datum"?,"scriptRef"?}]`
  (map Ogmios utxo response; keep field names exactly as here)
  - blockfrost-only mode: page through `GET {indexer_url}/addresses/{addr}/utxos?page=N&count=100`;
    `tx_hash`→txHash, `output_index`→index, `amount[]`→value (same unit conversion as balance),
    `data_hash`→datumHash, `inline_datum`→datum, `reference_script_hash`→scriptRef.
    NOTE: scriptRef is then the reference script **hash** (a JSON string), not the
    full `{language,cbor}` script object Ogmios returns. Upstream 404 → `[]`.

- `GET .../params`
  - cardano-kind: proxy Ogmios `queryLedgerState/protocolParameters`, return the Ogmios
    `result` object **verbatim** under `{"cardano": <result>}` (the client's Lucid provider maps it)
  - blockfrost-only mode: `GET {indexer_url}/epochs/latest/parameters` returned
    **verbatim** under `{"cardanoBf": <result>}` — a different key because the shape
    is Blockfrost's (snake_case), not Ogmios'; the client picks its mapping by key.
  - evm-kind: `{"evm":{"chainId":<num>,"gasPrice":"<wei>"}}` via `eth_chainId` + `eth_gasPrice`

- `POST .../submit` body `{"tx":"<hex>"}`
  - cardano-kind: if `submit_url` configured, POST raw CBOR bytes (`application/cbor`);
    otherwise Ogmios `submitTransaction` `{"params":{"transaction":{"cbor":"<hex>"}}}`.
    → `{"txHash":"..."}` (from upstream response; the `submit_url` path accepts both a
    JSON-quoted tx-hash string — Blockfrost `/tx/submit`, cardano-submit-api — and a
    plain unquoted hash)
  - evm-kind: `eth_sendRawTransaction` → `{"txHash":"0x..."}`

- `POST .../evaluate` (cardano-kind only) body `{"tx":"<hex>"}`
  → proxy Ogmios `evaluateTransaction` `{"params":{"transaction":{"cbor":"<hex>"}}}`, return the
  JSON-RPC `result` verbatim. No `ogmios_url` configured → 503
  `{"error":"evaluate requires an ogmios upstream"}`.

- `GET .../tx/{hash}`
  → `{"found":bool, "height"?:num, "timestamp"?:num}`
  - cardano-kind: look up via the configured indexer (see kinds below)
  - evm-kind: `eth_getTransactionReceipt` (found = receipt non-null; height from blockNumber)

- `GET .../address/{address}/txs?page=1&count=25`
  → `{"items":[TxSummary],"page":n}` where
  `TxSummary = {"hash","height"?,"timestamp"?,"fee"?,"inputs":[{"address","native","assets"?}],"outputs":[{"address","native","assets"?}]}`
  Adapters by config:
  - `indexer_kind: blockfrost` (Blockfrost-compatible RYO, **no** `/api/v0` prefix, no project_id):
    `GET {indexer_url}/addresses/{addr}/transactions?page=&count=&order=desc` then
    `GET {indexer_url}/txs/{hash}/utxos` per tx for inputs/outputs (bound concurrency).
  - `indexer_kind: koios` (Koios REST): `POST {indexer_url}/api/v1/address_txs`, then `POST /api/v1/tx_info`.
  - evm-kind with `explorer_api_url` (etherscan/Blockscout-v1 style):
    `GET {explorer_api_url}?module=account&action=txlist&address=&page=&offset=&sort=desc`,
    normalize each item to a TxSummary with a single input (from) and single output (to, value).
  - No indexer/explorer configured → 501 `{"error":"history not available for this chain"}`.

- `POST .../rpc` (evm-kind only) — JSON-RPC passthrough with a method whitelist:
  `eth_chainId, eth_blockNumber, eth_getBalance, eth_gasPrice, eth_maxPriorityFeePerGas,
  eth_feeHistory, eth_estimateGas, eth_call, eth_getTransactionCount, eth_getBlockByNumber,
  eth_getCode, eth_sendRawTransaction, eth_getTransactionReceipt, eth_getTransactionByHash,
  net_version`. Non-whitelisted method → 403. Body and response are raw JSON-RPC
  (single request object only, no batches). This is the transport viem points at.

## Prices
- `GET /v1/prices` → `{"apex":{"usd":<num>},"eth":{"usd":<num>}}`
  From CoinGecko `GET {coingecko_url}/api/v3/simple/price?ids={apex_id},{eth_id}&vs_currencies=usd`.
  CoinGecko ids via config; defaults: `apex_id: apex-4` (verified — AP3X), `eth_id: ethereum`.
  Cache in-memory for `cache_seconds` (default 60). Upstream failure with warm cache → serve stale.

## Bridge proxy (existing)
- `/v1/bridge/{network}/*` → reverse proxy to `skyline_url` for that network.
  Mainnet Skyline Web API (verified live): `https://web-api.mainnet.skylinebridge.tech`.
  Testnet URL: TODO (not discoverable from the public bundle).

## Config additions (config.example.yaml)
Per cardano chain: `indexer_kind: blockfrost|koios`. Per evm chain: `explorer_api_url`.
Top-level:
```yaml
prices:
  coingecko_url: "https://api.coingecko.com"
  apex_id: "apex-4"
  eth_id: "ethereum"
  cache_seconds: 60
```
Known upstream values:
- vector mainnet: indexer blockfrost `https://blockfrost.vector.mainnet.apexfusion.org`
- vector testnet: indexer koios `https://koios.vector.testnet.apexfusion.org`
- nexus explorers: `https://explorer.nexus.{mainnet,testnet}.apexfusion.org/api` (etherscan-v1 style, verified)
- base explorers (Blockscout, keyless): `https://base.blockscout.com/api`, `https://base-sepolia.blockscout.com/api`
- prime testnet: Ogmios `http://ogmios.prime.testnet.apexfusion.org:1337` (plain HTTP, raw port) +
  indexer `https://blockfrost.prime.testnet.apexfusion.org` and submit `.../tx/submit` (raw CBOR POST)
- prime mainnet: Ogmios `https://ogmios.prime.mainnet.apexfusion.org` + indexer
  `https://blockfrost.prime.mainnet.apexfusion.org` and submit `.../tx/submit`
  (genesis network=mainnet, magic 764824073 → `addr1` prefix confirmed)
