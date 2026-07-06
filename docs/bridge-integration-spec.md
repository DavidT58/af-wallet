# Skyline bridge — Phase-2 integration spec

Researched 2026-07-05/06. Every claim is cited: `[docs]` = GitBook page, `[live]` = verified
against a deployed endpoint, `[bundle]` = extracted from a shipped UI JS bundle
(mainnet `https://skylinebridge.tech/static/js/main.c1d81dcd.js`, nswag-generated API
client in webpack module `92258`; legacy reactor testnet UI `https://reactor.testnet.apexfusion.org/static/js/main.b99ba7dd.js`),
`[chain]` = `eth_call` against the deployed contract, `[inferred]` = our reading, needs confirmation.

The **[bundle]-derived DTOs are the source of truth**: the GitBook pages lag the deployed
API (they still document `isNativeToken`, which the live API replaced with `tokenID`, and
they omit `createEth`, `layerZeroTransfer` and the `operationFee` response fields).

---

## 1. API surface summary + base URLs

### Base URLs

| Env | Web API base | Status |
|---|---|---|
| mainnet | `https://web-api.mainnet.skylinebridge.tech` | **verified** — `GET /settings` 200 [live] |
| testnet (canonical) | `https://partner-web-api-skyline.testnet.ethernal.work` | **verified** — referenced by the Skyline testnet UI at `https://skyline.testnet.ethernal.work/app`; `GET /settings` 200 with the **current-generation shape** (top-level `directionConfig` / `ecosystemTokens` / `enabledChains` / `layerZeroChains` / `settingsPerMode`; `settingsPerMode` has both `reactor` and `skyline`) [live 2026-07-06] |

Notes on the testnet host:
- **Full API parity with mainnet — no legacy-payload mode needed.** Verified by live DTO
  comparison: `POST /transaction/getCardanoTxFee` with the mainnet-style `tokenID` DTO
  (prime→nexus, sender = a testnet bridging address) returns
  `{"fee":"195945","bridgingFee":"1000010","operationFee":"0"}` — identical field names
  and string-amount encoding to mainnet [live]. `POST /transaction/createEth` exists and
  returns the same `{bridgingTx:{ethTx:{from,to,value,data},…}}` shape with the same
  `0x26021e91` Gateway `withdraw` selector; the **testnet Nexus Gateway is
  `0x43Bca3122Efa14C68F9d385e3b4Da8847eca32Ba`** [live]. `layerZeroTransfer`,
  `bridgingTransactionSubmitted`, `bridgeTransaction/filter` and
  `settings/getBridgingAddresses` are all present (400 on empty body / valid data on GET;
  testnet bridging addresses are `addr_test1…`) [live].
- **`layerZeroChains` is an empty array on testnet** [live] — the LayerZero legs
  (nexus↔base↔bsc) are **mainnet-only** for now.
- Testnet reactor mode covers `prime, vector, nexus`; testnet skyline mode additionally
  lists experimental chains (`cardano, polygon, katana, ethereum, sei, arbitrum, scroll,
  unichain, solana`) and test tokens (ids 5–33) — out of Phase-2 scope [live `/settings`].
- Footnote — older deployment, do **not** target it: `https://web-api-bridge.ethernal.tech`
  (found in the reactor-only testnet UI bundle at `https://reactor.testnet.apexfusion.org`,
  embedded config module `97201`) still answers but is a previous API generation: flat
  `/settings` (`{bridgingSettings, enabledChains}`, legacy `allowedDirections`, nexus min
  fee in 1e6 scale), DTOs without `tokenID`/`operationFee`/`isLayerZero`, its
  `getCardanoTxFee` returns only `{"fee":"…"}` (no bridgingFee/operationFee; unknown
  request fields silently ignored), and `layerZeroTransfer`/`getBridgingAddresses` → 404 [live].
- `web-api.testnet.skylinebridge.tech` / `testnet.skylinebridge.tech` do **not resolve**
  (DNS NXDOMAIN) [live]; crt.sh for `skylinebridge.tech` shows only `*.mainnet.*`
  subdomains — the testnet lives under `ethernal.work` instead [live, crt.sh].

### Endpoint inventory (mainnet, all verified live unless noted)

No authentication. **CORS is origin-allowlisted** — `Access-Control-Allow-Origin` is only
emitted for `Origin: https://skylinebridge.tech` [live], so browser clients must go through
walletd's existing `/v1/bridge/{network}/*` reverse proxy (see `docs/backend-api.md`).
No swagger/openapi self-documentation is exposed (`/swagger`, `/openapi.json`, etc. all 404) [live].

| Method + path | Purpose | Source |
|---|---|---|
| `GET /settings` | full bridge config incl. `settingsPerMode`, `directionConfig`, `layerZeroChains`, `ecosystemTokens` | [docs](https://ethernal-6.gitbook.io/skyline/web-api/settings) + [live] |
| `GET /settings/getBridgingAddresses?chainId={chain}` | bridge hot addresses per chain (`{"addresses":[...]}`; `null` for evm chains) | [bundle]+[live] |
| `GET /settings/reactorValidatorChangeStatus` | `{"inProgress":bool}` — validator-set change in progress (bridging likely paused when true) | [bundle]+[live] |
| `POST /transaction/createCardano` | build unsigned Cardano bridging tx (source = prime/vector/cardano) | [docs](https://ethernal-6.gitbook.io/skyline/web-api/transaction) + [live] |
| `POST /transaction/getCardanoTxFee` | quote fees without building | [docs] + [live] |
| `POST /transaction/createEth` | **build unsigned EVM bridging tx (source = nexus, reactor mode)** — undocumented in GitBook | [bundle]+[live] |
| `POST /transaction/layerZeroTransfer` | server-side builder for the LayerZero OFT populated tx (nexus/base/bsc) — undocumented | [bundle]; exists live on mainnet and canonical testnet (400 on `{}`), but testnet has no LZ chains configured |
| `POST /transaction/bridgingTransactionSubmitted` | register submitted tx in bridge DB (returns `BridgeTransactionDto`) | [docs] + [live] |
| `POST /transaction/bridgingTransactionSubmittedActivated` | same DTO; called again after the EVM receipt confirms, with the real block number | [bundle] |
| `POST /transaction/bridgingTransactionUpdate` | `{originChain, originTxHash, txRaw}` — update recorded txRaw | [bundle] |
| `POST /transaction/bridgingTransactionDelete` | `{originChain, originTxHash}` — remove record when chain submission failed | [bundle] |
| `POST /transaction/bridgingTransactionActivate` | activate a pre-created record (same `{originChain, originTxHash}` shape [inferred]) | [bundle] |
| `GET /bridgeTransaction/{id}` | one bridging tx by numeric id | [docs](https://ethernal-6.gitbook.io/skyline/web-api/bridgetransaction) |
| `POST /bridgeTransaction/filter` | paginated history/status polling | [docs] + [live] |
| `GET /lockedTokens` / `GET /lockedTokens/transferred?` | TVL / totals per chain+tokenID | [bundle]+[live] |
| `POST /contact` | `{name, email, message}` contact form | [docs](https://ethernal-6.gitbook.io/skyline/web-api/contact) |

### Adjacent APIs (not needed for Phase 2)

- **Cardano API** (`/api/CardanoTx/CreateBridgingTx`, `/api/CardanoTx/GetBridgingTx`,
  `/api/CardanoTx/GetSettings`) — Go service, richer request (`transactions[]` multi-receiver,
  `skipUtxos`, `useFallback`), **requires `X-API-Key`**
  [docs](https://ethernal-6.gitbook.io/skyline/cardano-api/cardanotx). Live hosts exist:
  `cardano-api.mainnet.skylinebridge.tech` and `cardano-api-for-reactor.mainnet.skylinebridge.tech`
  both answer 401 without a key [live, discovered via crt.sh].
- **Oracle API** (`/api/BridgingRequestState/Get?chainId=&txHash=`,
  `/api/BridgingRequestState/GetMultiple?chainId=&txHash=&txHash=`,
  `/api/OracleState/Get?chainId=`, `/api/OracleState/GetHasTxFailed?chainId=&txHash=&ttl=`,
  `/api/Settings/Get`) — also `X-API-Key`-gated; status enum there has **7** values (no
  `Pending`) [docs](https://ethernal-6.gitbook.io/skyline/oracle-api/bridgingrequeststate).
  Public host unknown. The Web API's `/bridgeTransaction/filter` covers our needs without a key.

---

## 2. Route matrix (mainnet, wallet chains prime/vector/nexus/base)

Derived from live `/settings`: `settingsPerMode.reactor` covers `prime,vector,nexus`;
top-level `directionConfig` adds `base`/`bsc` legs; `layerZeroChains` lists the OFT
deployments [live]. Token ids: `1=AP3X`, `2=ADA`, `3=cAP3X`, `4=xADA`, `1000001=ETH`,
`1000002=BAP3X` (base), `1000003=BNAP3X` (bsc), `1000004=BNB` [live `/settings`].

| # | Route | Mechanism | Token mapping | Notes |
|---|---|---|---|---|
| 1 | prime → vector | Web-API unsigned Cardano tx (`createCardano`) | AP3X 1→1, `lockUnlock` | reactor mode [live settings] |
| 2 | vector → prime | `createCardano` | 1→1 | reactor |
| 3 | prime → nexus | `createCardano` | 1→1 | reactor; dst = native AP3X on nexus |
| 4 | vector → nexus | `createCardano` | 1→1 (also xADA 4→4 ERC-20 `0x9B33a8E6f6728DeE4F8f538C41e51Ed1B5af8FdC`) | reactor/skyline |
| 5 | nexus → prime | Web-API unsigned EVM tx (**`createEth`** → Gateway `withdraw`) | 1→1 | reactor; verified live, see §3B |
| 6 | nexus → vector | `createEth` | 1→1 (xADA 4→4 also configured) | reactor |
| 7 | nexus → base | **LayerZero OFT** (`layerZeroTransfer` helper or direct `send`) | AP3X 1 → BAP3X 1000002 | OFT `0x9208d82F121806A34a39bB90733b4C5c54F3993e`, dstEid 30184 |
| 8 | base → nexus | LayerZero OFT | 1000002 → 1 | dstEid 30384 |
| 9 | prime → base | **no single-hop route** — absent from `directionConfig` [live] | — | two hops: #3 then #7 |
| 10 | base → prime | no single-hop route | — | #8 then #5 |
| 11 | vector → base | no single-hop route | — | #4 then #7 |
| 12 | base → vector | no single-hop route | — | #8 then #6 |

Out of scope but configured: cardano↔prime (ADA/cAP3X, skyline mode, `createCardano`),
nexus↔bsc and base↔bsc (LayerZero, dstEid 30102, txType Legacy).
**Testnet** (`partner-web-api-skyline.testnet.ethernal.work`): routes 1–6 exist (reactor
mode, prime/vector/nexus full mesh); routes 7–8 do **not** — `layerZeroChains` is empty,
LayerZero legs are mainnet-only [live testnet `/settings`].

---

## 3. Per-mechanism implementation

Chain-name enum used everywhere (`ChainEnum` [bundle]):
`prime | vector | nexus | cardano | polygon | ethereum | katana | sei | arbitrum | scroll | unichain | base | bsc`.
(The GitBook OpenAPI enums showing only `["cardano","prime"]` are a doc-generation
artifact; the live API accepts the full set — verified with `originChain:"nexus"` [live].)

All amounts are decimal **strings** in the source chain's smallest unit (lovelace for
prime/vector/cardano, wei for nexus/base/bsc), except the `createEth` response, which uses
**hex quantity strings** (`"0x..."`) [live].

### 3A. Cardano-source routes (prime/vector → anywhere): unsigned-tx flow

1. **Quote (optional)** — `POST /transaction/getCardanoTxFee`, body = `CreateTransactionDto`
   (below). Live response (verified prime→nexus): `{"fee":"191151","bridgingFee":"1000010","operationFee":"0"}`
   — `fee` = source-chain tx fee, `bridgingFee`/`operationFee` = clamped-to-minimum bridge fees [live].
2. **Build** — `POST /transaction/createCardano` with:

   ```jsonc
   // CreateTransactionDto [bundle class I; docs page lags: it shows isNativeToken instead of tokenID]
   {
     "senderAddress":      "addr1...",       // source-chain address (its UTxOs fund the tx)
     "originChain":        "prime",
     "destinationChain":   "nexus",
     "destinationAddress": "0x...",
     "amount":             "1000000",        // EXCLUDES fees; source smallest unit
     "tokenID":            1,                // 1 = AP3X; pick srcTokenID from settings.directionConfig[src].destChain[dst]
     "bridgingFee":        "0",              // "0" ⇒ server substitutes the minimum (UI does this) [bundle]
     "operationFee":       "0",
     "utxoCacheKey":       null              // optional; enables server-side spent-UTxO caching across retries
   }
   ```

   Response (`CreateCardanoTransactionResponseDto` [bundle class `_`]):

   ```jsonc
   {
     "txRaw": "<cbor hex>",            // UNSIGNED Cardano tx
     "txHash": "<hex>",
     "bridgingFee": "…", "operationFee": "…",
     "isFallback": false,              // echo into bridgingTransactionSubmitted
     "amount": "…",                    // currency actually moved (lovelace)
     "nativeTokenAmount": [ {"tokenID": 4, "amount": "…"} ]   // present when bridging a native token
   }
   ```

3. **Sign** — the wallet signs `txRaw` (add payment-key witness; Lucid/CSL). This is the
   only signing step; the tx pays `amount + bridgingFee + operationFee` to the bridge
   multisig address with bridging metadata attached (see
   [docs bridge-components/oracle](https://ethernal-6.gitbook.io/skyline/bridge-components/oracle)).
   Bridge addresses for sanity-checking outputs: `GET /settings/getBridgingAddresses?chainId=prime` [live].
4. **Submit + register (in parallel, as the UI does [bundle])** —
   submit signed CBOR via walletd `POST /v1/chains/{net}/{chain}/submit`, and
   `POST /transaction/bridgingTransactionSubmitted`:

   ```jsonc
   // TransactionSubmittedDto [bundle class M]
   {
     "originChain": "prime", "destinationChain": "nexus",
     "originTxHash": "<txHash from step 2>",
     "senderAddress": "addr1...",
     "receiverAddrs": ["0x..."],
     "amount": "<amount + bridgingFee + operationFee>",   // TOTAL, per UI code [bundle]
     "nativeTokenAmount": "<sum of nativeTokenAmount[] or '0'>",
     "tokenID": <nativeTokenAmount>0 ? tokenID : 0>,
     "txRaw": "<unsigned txRaw from step 2>",
     "isFallback": <from step 2>,
     "isLayerZero": false
   }
   ```

   Returns a `BridgeTransactionDto` (status `Pending`). If the **chain submit fails**, the
   UI deletes the record: `POST /transaction/bridgingTransactionDelete {originChain, originTxHash}` [bundle].

### 3B. EVM-source reactor routes (nexus → prime/vector): `createEth`

`POST /transaction/createEth`, body = the **same `CreateTransactionDto`** (verified live —
this exact call succeeded):

```
curl -X POST https://web-api.mainnet.skylinebridge.tech/transaction/createEth \
  -H 'Content-Type: application/json' \
  -d '{"senderAddress":"0x…","originChain":"nexus","destinationChain":"prime",
       "destinationAddress":"addr1…","amount":"2000000000000000000",
       "tokenID":1,"bridgingFee":"0","operationFee":"0"}'
```

Live response (`CreateEthTransactionResponseDto` [bundle classes S/k/E]):

```jsonc
{
  "approvalTx": { "from","to","value","data" },   // OPTIONAL — only for ERC-20 sources (e.g. xADA); absent for native AP3X
  "bridgingTx": {
    "ethTx": {
      "from":  "0x…",                                  // echoes senderAddress
      "to":    "0x682388D557B3a662706FC5CEbe073F2BFD14F105",  // Nexus Gateway contract [live]
      "value": "0x29a22d33449ea000",                   // amount + bridgingFee (3.00001e18 wei here)
      "data":  "0x26021e91…"                           // Gateway withdraw call, see below
    },
    "bridgingFee": "0xde0bfcbf5d6a000",   // 1.00001e18 wei — hex quantities on this endpoint [live]
    "operationFee": "0x0",
    "tokenAmount": "0x0", "tokenID": 0,   // non-zero when bridging an ERC-20 native token
    "isFallback": false
  }
}
```

Decoding the observed calldata [live, inferred]: selector `0x26021e91` with arguments
`(uint8 destinationChainId=1, (string receiver, uint256 amount)[] receivers=[("addr1…", 2e18)], uint256 feeAmount=1.00001e18)`
— i.e. the apex-bridge Gateway `withdraw(uint8,(string,uint256)[],uint256) payable`, and
`msg.value = Σamounts + feeAmount` for the native currency. Numeric chain ids: prime=1
observed; vector/nexus ids unconfirmed. The same call on the canonical testnet API returns
an identical response with the testnet Gateway `to: 0x43Bca3122Efa14C68F9d385e3b4Da8847eca32Ba`
[live]. The wallet never builds this itself — it fills in
`nonce`/`gas`/EIP-1559 fees (**txType London** for nexus [live `/settings.layerZeroChains`]),
signs `ethTx`, and submits via walletd `/submit` or `/rpc`.

Post-submit registration (exactly what the UI does [bundle]):
1. As soon as the tx hash is known → `POST /transaction/bridgingTransactionSubmitted` with
   `TransactionSubmittedDto`: `amount = ethTx.value` (decimal string), `nativeTokenAmount = tokenAmount`,
   `tokenID` (0 if no token), `isLayerZero:false`,
   `txRaw = JSON.stringify({...txRequest, block: currentBlock + TTL})` (TTL constant lives in the UI, value unconfirmed).
2. After the receipt confirms → `POST /transaction/bridgingTransactionSubmittedActivated`
   with the same DTO but `originTxHash = receipt.transactionHash` and `txRaw`'s `block = receipt.blockNumber`.
   `bridgingTransactionUpdate {originChain, originTxHash, txRaw}` is used in the retry/fallback path.

### 3C. LayerZero OFT routes (nexus ↔ base ↔ bsc)

Config from live `/settings.layerZeroChains`: OFT `0x9208d82F121806A34a39bB90733b4C5c54F3993e`
on all three chains; endpoint ids (`chainID` field) nexus **30384**, base **30184**, bsc
**30102**; `txType` London (bsc: Legacy) [live].

Verified on-chain facts (eth_call, Base via `https://base.blockscout.com/api/eth-rpc` and
`https://mainnet.base.org`; Nexus via `https://rpc.nexus.mainnet.apexfusion.org`) [chain]:

| View | Base | Nexus |
|---|---|---|
| `token()` | itself (it IS the ERC-20, symbol/name `BAP3X`) | `0x0` → **native OFT adapter** (AP3X is the gas token) |
| `approvalRequired()` | `false` | `false` |
| `sharedDecimals()` / `decimals()` | 6 / 18, `decimalConversionRate()` = 1e12 | 6 (localDecimals 18) |
| `endpoint()` | `0x1a44076050125825900e736C501f859c50fE728c` (canonical LZ V2 EndpointV2) | `0x6F475642a6e85809B1c36Fa62763669b1b48DD5B` |
| `peers(30384)`/`peers(30102)` (on Base) | both = same address bytes32-padded | `peers(30184)` on Nexus = same address |
| `enforcedOptions(dstEid, 1 /*SEND*/)` | `0x00030100110100000000000000000000000000013880` → type-3 options, 80 000 (0x13880) lzReceive gas; identical for eids 30384 and 30102 | — |

Contract is **verified on Base Blockscout** (`api?module=contract&action=getabi` returns the
full ABI [live]); **not verified on the Nexus explorer** ("Contract source code not verified") [live].

Two integration options:

**Option 1 (recommended — matches the production UI [bundle]):** let the Web API build the tx.

`POST /transaction/layerZeroTransfer` with (`LayerZeroTransferDto` [bundle class N]):

```jsonc
{
  "srcChainName": "nexus", "dstChainName": "base",
  "oftAddress": "0x9208d82F121806A34a39bB90733b4C5c54F3993e",  // from settings.layerZeroChains
  "from": "0x<sender>", "to": "0x<receiver>",
  "amount": "1000000000000000000",       // wei (18 dec)
  "validate": false                       // optional: options, composeMsg, oftCmd
}
```

Response [bundle classes R/O/P/T/j/F]:

```jsonc
{
  "transactionData": {
    "populatedTransaction": { "to", "data", "value" },   // the OFT send() call, fee already included in value
    "approvalTransaction": { "to", "data", "value" }     // optional (ERC-20 approve) — present per UI code
  },
  "metadata": {
    "properties": { "dstOftAddress","dstOftType","dstChainName","amount","sharedDecimals","localDecimals" },
    "timestamps": { "created" }
  },
  "dstTxHistory": [], "shouldSimulate", "type", "created", "dstChainName", "transactionType"
}
```

Wallet: (a) if `approvalTransaction` present — sign+submit it and await success receipt;
(b) gas-estimate + sign + submit `populatedTransaction` (add `from`; txType from
`layerZeroChains[src].txType`); (c) register it:
`POST /transaction/bridgingTransactionSubmitted` with `isLayerZero: true`,
`amount = populatedTransaction.value`, `nativeTokenAmount = "0"`/`tokenID = 0` when the source
token is native (nexus), else `nativeTokenAmount = metadata.properties.amount` and the source
tokenID [bundle]. LZ fee for display: `value - metadata.properties.amount` on nexus
(native), or just `value` on base/bsc (ERC-20 source, fee-only value) [bundle].

**Option 2: direct viem integration (OFT v2).** Verified ABI fragments from Base Blockscout, verbatim [live]:

```json
[
 {"inputs":[{"components":[
    {"internalType":"uint32","name":"dstEid","type":"uint32"},
    {"internalType":"bytes32","name":"to","type":"bytes32"},
    {"internalType":"uint256","name":"amountLD","type":"uint256"},
    {"internalType":"uint256","name":"minAmountLD","type":"uint256"},
    {"internalType":"bytes","name":"extraOptions","type":"bytes"},
    {"internalType":"bytes","name":"composeMsg","type":"bytes"},
    {"internalType":"bytes","name":"oftCmd","type":"bytes"}],
   "internalType":"struct SendParam","name":"_sendParam","type":"tuple"},
  {"internalType":"bool","name":"_payInLzToken","type":"bool"}],
  "name":"quoteSend",
  "outputs":[{"components":[
    {"internalType":"uint256","name":"nativeFee","type":"uint256"},
    {"internalType":"uint256","name":"lzTokenFee","type":"uint256"}],
   "internalType":"struct MessagingFee","name":"msgFee","type":"tuple"}],
  "stateMutability":"view","type":"function"},
 {"inputs":[
  {"components":[
    {"internalType":"uint32","name":"dstEid","type":"uint32"},
    {"internalType":"bytes32","name":"to","type":"bytes32"},
    {"internalType":"uint256","name":"amountLD","type":"uint256"},
    {"internalType":"uint256","name":"minAmountLD","type":"uint256"},
    {"internalType":"bytes","name":"extraOptions","type":"bytes"},
    {"internalType":"bytes","name":"composeMsg","type":"bytes"},
    {"internalType":"bytes","name":"oftCmd","type":"bytes"}],
   "internalType":"struct SendParam","name":"_sendParam","type":"tuple"},
  {"components":[
    {"internalType":"uint256","name":"nativeFee","type":"uint256"},
    {"internalType":"uint256","name":"lzTokenFee","type":"uint256"}],
   "internalType":"struct MessagingFee","name":"_fee","type":"tuple"},
  {"internalType":"address","name":"_refundAddress","type":"address"}],
  "name":"send",
  "outputs":[
   {"components":[
     {"internalType":"bytes32","name":"guid","type":"bytes32"},
     {"internalType":"uint64","name":"nonce","type":"uint64"},
     {"components":[
       {"internalType":"uint256","name":"nativeFee","type":"uint256"},
       {"internalType":"uint256","name":"lzTokenFee","type":"uint256"}],
      "internalType":"struct MessagingFee","name":"fee","type":"tuple"}],
    "internalType":"struct MessagingReceipt","name":"msgReceipt","type":"tuple"},
   {"components":[
     {"internalType":"uint256","name":"amountSentLD","type":"uint256"},
     {"internalType":"uint256","name":"amountReceivedLD","type":"uint256"}],
    "internalType":"struct OFTReceipt","name":"oftReceipt","type":"tuple"}],
  "stateMutability":"payable","type":"function"},
 {"inputs":[],"name":"approvalRequired","outputs":[{"internalType":"bool","name":"","type":"bool"}],"stateMutability":"pure","type":"function"},
 {"inputs":[],"name":"token","outputs":[{"internalType":"address","name":"","type":"address"}],"stateMutability":"view","type":"function"},
 {"inputs":[],"name":"sharedDecimals","outputs":[{"internalType":"uint8","name":"","type":"uint8"}],"stateMutability":"view","type":"function"},
 {"inputs":[],"name":"decimalConversionRate","outputs":[{"internalType":"uint256","name":"","type":"uint256"}],"stateMutability":"view","type":"function"}
]
```

(`quoteOFT(SendParam) → (OFTLimit{minAmountLD,maxAmountLD}, OFTFeeDetail[]{feeAmountLD,description}, OFTReceipt{amountSentLD,amountReceivedLD})`
is also available for limits/slippage [live ABI].)

viem recipe:

```ts
const oft = '0x9208d82F121806A34a39bB90733b4C5c54F3993e';
const EIDS = { nexus: 30384, base: 30184, bsc: 30102 };            // [live /settings]
const amountLD = amountWei - (amountWei % 1_000_000_000_000n);      // strip dust below 6 shared decimals [chain]
const sendParam = {
  dstEid: EIDS.base,
  to: pad(receiver, { size: 32 }),          // address left-padded to bytes32
  amountLD,
  minAmountLD: amountLD,                    // dust already stripped; or use quoteOFT().oftReceipt.amountReceivedLD
  extraOptions: '0x',                       // enforcedOptions(dstEid,1) already grants 80k lzReceive gas [chain]
  composeMsg: '0x',
  oftCmd: '0x',
};
const { nativeFee } = (await read(oft, 'quoteSend', [sendParam, false]));
await write(oft, 'send', [sendParam, { nativeFee, lzTokenFee: 0n }, sender], {
  value: source === 'nexus' ? amountLD + nativeFee   // native OFT adapter: token()==0x0 [chain]
                            : nativeFee,             // base/bsc: OFT is the ERC-20 itself, approvalRequired()==false [chain]
});
```

Nexus txs are London-type; bsc Legacy [live `/settings`]. All EVM RPC goes through walletd
`POST /v1/chains/{net}/{chain}/rpc` (whitelist already covers `eth_call`, `eth_estimateGas`,
`eth_sendRawTransaction`). If Option 2 is used, still call `bridgingTransactionSubmitted`
with `isLayerZero:true` so the transfer shows up in `/bridgeTransaction/filter` history
(the Skyline DB is the only unified history source; see §4).

---

## 4. Status tracking

8 statuses (Web API enum, [docs Models](https://ethernal-6.gitbook.io/skyline/web-api/models) + [bundle]):

```
Pending → DiscoveredOnSource → SubmittedToBridge → IncludedInBatch
        → SubmittedToDestination → ExecutedOnDestination
                                 ↘ FailedToExecuteOnDestination (bridge retries it! [docs oracle])
   any → InvalidRequest (validation failed on source)
```

- `Pending` is Web-API-only (set by `bridgingTransactionSubmitted` before the Oracle
  observes the tx); the Oracle API enum has only the other 7
  [docs oracle-api/models](https://ethernal-6.gitbook.io/skyline/oracle-api/models).
- Terminal: `ExecutedOnDestination`, `InvalidRequest`. Treat
  `FailedToExecuteOnDestination` as *retryable* — per
  [docs bridge-components/oracle](https://ethernal-6.gitbook.io/skyline/bridge-components/oracle)
  failed batch claims "will be reprocessed"; only surface it as failed if it persists.
- Stuck-`Pending` detection: Oracle API `GET /api/OracleState/GetHasTxFailed?chainId=&txHash=&ttl=`
  ("failed if not found on Oracle and TTL expired") — API-key gated, so Phase 2 falls back
  to our own chain-side tx lookup + timeout.

Polling (mainnet, verified):

- `POST /bridgeTransaction/filter` — body `BridgeTransactionFilterDto` [bundle class z]:
  required `senderAddress`, `originChain`; optional `destinationChain`, `page` (**0-indexed**),
  `perPage` (default 10 [live]), `amountFrom/amountTo`, `nativeTokenAmountFrom/To`,
  `orderBy`, `order`, `receiverAddress`, `onlyReactor` (bool — reactor-mode txs only, undocumented [bundle]).
  Returns `{items: BridgeTransactionDto[], page, perPage, total}`; default sort createdAt
  desc [docs]. Minimal body verified live: `{"senderAddress":"addr1…","originChain":"prime"}` →
  `{"items":[],"page":0,"perPage":10,"total":0}`.
- `GET /bridgeTransaction/{id}` → single `BridgeTransactionDto`, 404 if unknown [docs].

`BridgeTransactionDto` (live shape [bundle class D] — docs omit the last three):
`{id, senderAddress, receiverAddresses (string), amount, nativeTokenAmount, tokenID,
originChain, destinationChain, sourceTxHash, destinationTxHash?, status, createdAt,
finishedAt?, isLayerZero, isRefund}`.

Per-status UX mapping: Pending/DiscoveredOnSource = "confirming on source";
SubmittedToBridge/IncludedInBatch = "in bridge"; SubmittedToDestination = "finalizing";
ExecutedOnDestination = success (use `destinationTxHash`); InvalidRequest = failed
(funds not bridged); FailedToExecuteOnDestination = "delayed — bridge retrying".
For LayerZero routes the same DB record exists if we registered it (`isLayerZero:true`);
destination-side confirmation can additionally be checked by watching the OFT `send()`
receipt guid on LayerZero Scan (out of scope for Phase 2).

---

## 5. Fees & limits (live values, 2026-07-05 — operator-tunable; always refetch `/settings`)

### Mainnet, reactor mode (`settingsPerMode.reactor.bridgingSettings`) [live]

| Setting | prime | vector | nexus |
|---|---|---|---|
| `minChainFeeForBridging` | 1 000 010 lovelace | 1 000 010 lovelace | 1 000 010 000 000 000 000 wei |
| `minOperationFee` | — (empty map) | — | — |
| `minUtxoChainValue` | 1 000 000 | 1 000 000 | n/a |
| `minValueToBridge` | 1 000 000 (global, 1e6 scale) | | |
| `maxAmountAllowedToBridge` | `"1000000000000000000000000"` (1e24, global) | | |
| `maxReceiversPerBridgingRequest` | 4 (global) | | |

Skyline mode (cardano legs): `minChainFeeForBridging` 4 000 000 (cardano/prime/vector) /
4e18 wei (nexus); `minChainFeeForBridgingTokens` 2 860 000; `minOperationFee` all 0;
`minColCoinsAllowedToBridge` 1 [live].

### Testnet (`partner-web-api-skyline.testnet.ethernal.work`, reactor mode) [live 2026-07-06]

**Identical to mainnet reactor**: `minChainFeeForBridging` prime/vector 1 000 010
lovelace, nexus 1 000 010 000 000 000 000 wei (properly wei-scaled, unlike the legacy
API); `minOperationFee` empty; `minUtxoChainValue` prime/vector 1 000 000;
`minValueToBridge` 1 000 000; `maxAmountAllowedToBridge` `"1000000000000000000000000"`;
`maxReceiversPerBridgingRequest` 4. Live fee quote prime→nexus:
`{"fee":"195945","bridgingFee":"1000010","operationFee":"0"}`.
(Legacy `web-api-bridge.ethernal.tech` differs: nexus min fee reported as `1000010` in 1e6
scale, `maxAmountAllowedToBridge` 1e12, and its reactor UI adds a client-side
`potentialWalletFee: 500000` headroom buffer [bundle] — irrelevant once we target the
canonical host.)

### How fees plug into `createCardano` / `createEth`

- `bridgingFee` — "fee covering the submission of the transaction on the destination
  chain", **charged on the source chain in source-chain units**, on top of `amount`
  [docs Transaction page + live: prime→nexus quote returned `bridgingFee:"1000010"` lovelace].
- `operationFee` — "operational cost of processing the bridging request", same treatment;
  currently 0 everywhere [live].
- **Pass `"0"` for both** in `CreateTransactionDto`; the server substitutes the minimums
  and returns the effective values in the response — this is what the production UI does
  [bundle]. Passing a value below minimum is what the mins protect against (expect 400);
  passing higher should tip the destination submitter [inferred].
- Client-side validation before calling: `amount ≥ minValueToBridge` (scale to wei ×1e12
  for nexus), `amount ≤ maxAmountAllowedToBridge`, receivers ≤ 4, and for Cardano
  destinations each output ≥ `minUtxoChainValue[dst]`.
- LayerZero routes do **not** use these fees at all: cost = LZ `MessagingFee.nativeFee`
  (from `quoteSend` or baked into `populatedTransaction.value`) + gas. Note the 6-shared-
  decimals dust rule: wei amounts not divisible by 1e12 are truncated [chain].
- Sender also pays the normal source-chain tx fee (`fee` in `getCardanoTxFee`; gas for EVM).

---

## 6. Open questions blocking implementation

*(Resolved 2026-07-06: the canonical testnet Web API is
`partner-web-api-skyline.testnet.ethernal.work` — current API generation, full DTO parity
with mainnet, so no legacy-payload mode is needed. The former open question about
`web-api-bridge.ethernal.tech` is closed; that host is a stale older deployment.)*

1. **`minChainFeeForBridging` keying: source or destination chain?** Currently
   indistinguishable because configured values are numerically symmetric (1.00001 APEX
   everywhere, modulo units) — the prime→nexus quote returned 1 000 010 lovelace which fits
   both readings. → Resolve by reading the `sendtx` package in Ethernal's apex-bridge Go
   repo, or ask; irrelevant as long as we pass `"0"` and use server-returned fees.
2. **Numeric chain-ID mapping in the Gateway calldata** (`destinationChainId`: prime=1
   observed; vector=?). Not needed if we treat `createEth`'s `ethTx` as opaque, which we
   should. → Confirm only if we ever build Gateway calls locally: call `createEth` for
   nexus→vector and diff word 1.
3. **EVM `txRaw` TTL constant** (`block: currentBlock + N` in `bridgingTransactionSubmitted`)
   and whether the Web API actually parses `txRaw` for EVM records. → Experiment: submit
   with `block: currentBlock + 30`, then confirm the record still transitions out of
   `Pending`; or ask Ethernal.
4. **Is `bridgingTransactionSubmitted` mandatory for the bridge to process a request, or
   history-only?** The Oracle discovers source txs independently (observer watches the
   multisig/Gateway [docs bridge-components/oracle]), suggesting history-only — but the UI
   treats a double failure (chain + DB) as fatal. → Experiment on testnet: bridge without
   calling it and watch whether funds arrive & whether `/bridgeTransaction/filter` shows a
   record (created by the bridge) anyway.
5. **No testnet environment for the LayerZero legs** — the canonical testnet API has the
   `layerZeroTransfer` endpoint but `layerZeroChains` is empty (no OFT deployments
   configured) [live]. Phase-2 LZ testing therefore needs either mainnet dust amounts or
   the public LZ testnets with our own OFT — decide budget/approach with the team, or ask
   Ethernal whether a testnet OFT deployment is planned.
6. **`bridgingTransactionActivate` / `utxoCacheKey` exact semantics** (activate shape is
   `{originChain, originTxHash}` [inferred from class U]; cache key format unspecified).
   Only needed for retry-heavy UX. → Black-box test on testnet: create two txs with the
   same `utxoCacheKey` and check the second skips the first's UTxOs.
7. **`validate` / `shouldSimulate` in `layerZeroTransfer`** — UI always sends
   `validate:false` and ignores `shouldSimulate` [bundle]. → Try `validate:true` on mainnet
   with a dust transfer; if it server-simulates, we can drop our own `eth_estimateGas` preflight.
8. **Rate limits / abuse posture of the Web API** are unknown (no headers observed). Our
   walletd proxy should add modest caching for `/settings` (it's static config) and
   backoff on 429/5xx. → Ask Ethernal ops for limits before shipping polling defaults
   (suggest ≥10 s interval per pending tx).
