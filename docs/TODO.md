# af-wallet — remaining work

Living checklist. Phases follow the approved architecture plan (2026-07-05).
`[~]` = currently in flight.

## Phase 1 — wallet core (workflow running now)

- [x] Backend v1 data plane: balance / utxos / params / submit / evaluate / tx-status / history (blockfrost+koios+etherscan adapters) / EVM rpc passthrough / CoinGecko prices — live-smoked against real upstreams
- [x] `@af-wallet/core` engine: Lucid `BackendProvider`, session + wallet store, portfolio aggregation, Cardano send (Lucid `fromSeed`), EVM send (viem via backend rpc), amount utils, IndexedDB adapter — 67 unit tests green
- [x] shadcn/Tailwind UI: foundation + all nine screens (onboarding, unlock, dashboard, send, receive, history, book, settings, bridge placeholder)
- [x] End-to-end verify: full monorepo green + live smoke against Vector testnet, Nexus, Base, Skyline proxy — zero fixes needed
- [x] 3-lens adversarial review: 14 findings; all high/medium fixed — send review-step now pins network/account (was a real-funds bug), MV3 CSP fixed for WASM in the packaged extension, session expiry stamped (popup-close no longer defeats auto-lock), Max-button math corrected on both chain families, forgot-password wipe path added
- [x] Prime testnet support: blockfrost-only backend mode + Ogmios wiring, `addr_test1` derivation asymmetry, receive-screen testnet split, per-chain address plumbing
- [x] Web app build-time `VITE_BACKEND_URL`
- [~] Final Prime-delta audit + live verify (workflow tail running)
- [ ] Integrate, commit, push to `DavidT58/af-wallet`; CI green on GitHub
- [ ] Manual E2E on testnet: onboard → faucet-fund → send APEX on Vector testnet → history shows the tx (extension unpacked + web app)
- [x] `walletd` deploy kit: Dockerfile / compose / Traefik labels / prod config / runbook under `deploy/` — image built + healthcheck-smoked locally
- [ ] Web app needs a build-time `VITE_BACKEND_URL` (Pages deploy can't point at prod API via localStorage default)
- [ ] Actually deploy `walletd` to the box + point default backend URL at it

## Facts only David can supply

- [x] ~~Prime testnet endpoints~~ — Ogmios `http://ogmios.prime.testnet.apexfusion.org:1337/` + Blockfrost `blockfrost.prime.testnet.apexfusion.org` (indexer + `/tx/submit`). Full capability.
- [x] ~~Prime MAINNET endpoints~~ — David deployed them 2026-07-06: `ogmios.prime.mainnet.apexfusion.org` + `blockfrost.prime.mainnet.apexfusion.org` (+`/tx/submit`), live-verified; genesis says network=mainnet (magic 764824073) → **`addr1` prefix CONFIRMED**, no assumption left.
- [x] Prime testnet ogmios_url wired into config.example.yaml (`http://ogmios.prime.testnet.apexfusion.org:1337`)
- [x] ~~Prime address prefix~~ — Prime testnet uses `addr_test1...` (real testnet flag); Vector testnet runs with mainnet flag (`addr1`). Prime mainnet assumed `addr1` — confirm when mainnet endpoints exist.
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
- [ ] Staking suite: **Prime only** (no staking on Vector — David, 2026-07-06): delegation certs via Lucid, pool browser, rewards history, 5-day epoch countdown

## Eternl-restore parity (PRIORITIZED into current phase — David, 2026-07-06)

- [ ] Multi-address discovery on restore (queued behind the Prime verify tail): gap-limit scan of payment indices `/0/0..n`, read-side aggregation first (balances/history include higher indices), then multi-address spending (custom Lucid wallet adapter signing with all needed payment keys)
- [ ] BIP-39 passphrase ("25th word") support on restore

## Hardening backlog

- [ ] Move signing into the background service worker with an approval UI (Phase 1 signs in the popup context)
- [ ] Argon2id KDF option for the vault (v1 = PBKDF2-600k; keep v1 vaults readable)
- [ ] Production CORS allowlist + strict web-app CSP
- [ ] Configurable auto-lock timeout

## Long-term

- [ ] Cardano mainnet as a chain (skyline-mode ADA/cAP3X flows), BSC leg
- [ ] Ledger hardware wallet; coin control / UTxO tools; NFT gallery; CIP-45 / WalletConnect; watch-only accounts; paste-foreign-chain-address → auto-offer bridge+send
- [ ] Self-hosted indexer fleet behind `walletd` when traffic justifies it
