# af-wallet — remaining work

Living checklist. Phases follow the approved architecture plan (2026-07-05).
`[~]` = currently in flight.

## Phase 1 — wallet core (workflow running now)

- [x] Backend v1 data plane: balance / utxos / params / submit / evaluate / tx-status / history (blockfrost+koios+etherscan adapters) / EVM rpc passthrough / CoinGecko prices — live-smoked against real upstreams
- [x] `@af-wallet/core` engine: Lucid `BackendProvider`, session + wallet store, portfolio aggregation, Cardano send (Lucid `fromSeed`), EVM send (viem via backend rpc), amount utils, IndexedDB adapter — 67 unit tests green
- [~] shadcn/Tailwind UI: foundation (design system, `WalletApp` shell, contexts, app wiring) + onboarding/unlock/dashboard/receive/history DONE; send/book/settings/bridge screens still stubs (agent hit session limit — resumed)
- [~] Workflow verify pass (typecheck/tests/builds + live smoke) and 3-lens adversarial review + fixes (hit session limit — resumed)
- [ ] Integrate, commit, push to `DavidT58/af-wallet`; CI green on GitHub
- [ ] Manual E2E on testnet: onboard → faucet-fund → send APEX on Vector testnet → history shows the tx (extension unpacked + web app)
- [x] `walletd` deploy kit: Dockerfile / compose / Traefik labels / prod config / runbook under `deploy/` — image built + healthcheck-smoked locally
- [ ] Web app needs a build-time `VITE_BACKEND_URL` (Pages deploy can't point at prod API via localStorage default)
- [ ] Actually deploy `walletd` to the box + point default backend URL at it

## Facts only David can supply

- [ ] Prime endpoints: Ogmios / indexer / submit URLs, mainnet + testnet (`ogmios.prime.*` doesn't resolve publicly) — until then Prime shows "not configured"
- [ ] Confirm Prime address prefix is `addr1` (assumed; affects derivation display only)
- [x] ~~Skyline testnet Web API~~ — `https://partner-web-api-skyline.testnet.ethernal.work` (current generation, reactor+skyline modes; from David's pointer to skyline.testnet.ethernal.work/app). LayerZero legs are mainnet-only for now.
- [x] ~~bAP3X on Base~~ — the OFT contract IS the ERC-20 (`token()` = self): `0x9208d82F121806A34a39bB90733b4C5c54F3993e`
- [ ] Product name/branding decision (currently "Apex Fusion Wallet") + icon set (extension icons, PWA manifest icons)

## Phase 2 — bridging (the MVP point)

- [x] Full integration spec: `docs/bridge-integration-spec.md` — live-verified DTOs (GitBook lags the API: `tokenID` not `isNativeToken`), route matrix (8/12 routes single-hop; all base↔prime/vector routes are TWO hops), fees verified live, 9 open questions with resolving experiments
- [ ] Reactor-mode flows from UTxO chains (Prime/Vector → anywhere): `getCardanoTxFee` quote → `createCardano` unsigned tx → **sign externally-built CBOR** (CML witness-set path, not `newTx()`) → submit → `bridgingTransactionSubmitted` (+ `...Activated` after confirmation)
- [ ] Nexus-source flows (mechanism SOLVED): `POST /transaction/createEth` → `{approvalTx?, bridgingTx.ethTx}`; Gateway contract `0x682388D557B3a662706FC5CEbe073F2BFD14F105` `withdraw(uint8, (string,uint256)[], uint256)`, `msg.value = amount + bridgingFee`; wallet fills nonce/gas, signs, submits, registers
- [ ] EVM↔EVM legs via LayerZero OFT `0x9208d82F121806A34a39bB90733b4C5c54F3993e` (eids: nexus 30384, base 30184, bsc 30102): `quoteSend`+`send` (verified ABI in spec); Nexus side is a native adapter (`value = amountLD + nativeFee`); sharedDecimals 6 ⇒ guard 1e12-wei dust truncation
- [ ] Testnet bridge E2E against `partner-web-api-skyline.testnet.ethernal.work` (current-gen API — legacy-payload mode likely unnecessary; confirm DTO parity with mainnet)
- [ ] Bridge UI: route picker (respect `/settings` direction config + min amounts: ~1 APEX reactor, 4 external), fee preview, confirm, progress timeline over the 8 statuses, bridge history
- [ ] Extension: `chrome.alarms` status polling + notification on ExecutedOnDestination / failure
- [ ] Testnet E2E bridge run (blocked on testnet API URL), then mainnet flip + small-amount real-funds test
- [ ] Launch: Chrome Web Store listing (privacy policy, crypto-wallet disclosures, review), web app deploy (e.g. Cloudflare Pages)

## Phase 3 — differentiators

- [ ] Omni-APEX rebalancing: unified APEX balance + one-click consolidate/distribute across chains (auto-bridge)
- [ ] dApp connector, EVM first: EIP-1193 + EIP-6963 injected provider (Nexus/Base), approval popups, per-origin permissions; then CIP-30 for Prime/Vector
- [ ] Staking suite: Prime delegation (delegation certs via Lucid), pool browser, rewards history, epoch countdowns (Prime 5d / Vector 1d); Vector staking

## Hardening backlog

- [ ] Move signing into the background service worker with an approval UI (Phase 1 signs in the popup context)
- [ ] Argon2id KDF option for the vault (v1 = PBKDF2-600k; keep v1 vaults readable)
- [ ] Production CORS allowlist + strict web-app CSP
- [ ] Configurable auto-lock timeout

## Long-term

- [ ] Cardano mainnet as a chain (skyline-mode ADA/cAP3X flows), BSC leg
- [ ] Ledger hardware wallet; coin control / UTxO tools; NFT gallery; CIP-45 / WalletConnect; watch-only accounts; paste-foreign-chain-address → auto-offer bridge+send
- [ ] Self-hosted indexer fleet behind `walletd` when traffic justifies it
