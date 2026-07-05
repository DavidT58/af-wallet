# Skyline bridge — integration notes (verified 2026-07-05)

Facts gathered live from the production bridge; this drives the Phase-2 bridging work.

## API
- Mainnet Web API: `https://web-api.mainnet.skylinebridge.tech` (found in the
  skylinebridge.tech JS bundle; `GET /settings` returns the full bridge config).
- Testnet Web API host: **unknown** — not shipped in the public bundle. Ask the team.
- Docs: https://ethernal-6.gitbook.io/skyline (Web API / Oracle API / Cardano API sections).

## Two run modes (`settingsPerMode` from /settings)
- **reactor** — intra-ecosystem APEX: chains `prime, vector, nexus`. Token AP3X (id 1),
  `lockUnlock: true`, `chainSpecific: "lovelace"`. Min bridging fee ≈ 1.00001 APEX
  (prime/vector, lovelace) / 1.00001e18 wei (nexus). `minValueToBridge: 1 APEX`,
  `maxReceiversPerBridgingRequest: 4`, `minUtxoChainValue: 1 APEX`.
- **skyline** — external: chains `cardano, prime, vector, nexus`. ADA + wrapped tokens
  (e.g. cAP3X on Cardano: policy `5aa591a3a324aef2e168a3819f619488fdd19451b4040fcfe2633eb8.cAP3X`).
  Min bridging fee 4 ADA/APEX; token-bridging fee floor 2.86; direction config maps
  src/dst token ids per chain pair.

## EVM ↔ EVM legs are LayerZero OFT (not the Web API tx builder)
- OFT contract `0x9208d82F121806A34a39bB90733b4C5c54F3993e` (same address on all three),
  LayerZero endpoint IDs: nexus `30384`, base `30184`, bsc `30102`; txType London (bsc: Legacy).
- So Base/BSC bridging = `quoteSend` + `send` on the OFT via viem. UTxO-involving routes
  go through the Web API unsigned-tx flow (`POST /transaction/createCardano` → sign → submit
  → `POST /transaction/bridgingTransactionSubmitted` → poll `/bridgeTransaction/filter`).

## Statuses (8)
Pending, DiscoveredOnSource, InvalidRequest, SubmittedToBridge, IncludedInBatch,
SubmittedToDestination, FailedToExecuteOnDestination, ExecutedOnDestination.
Terminal: ExecutedOnDestination, FailedToExecuteOnDestination, InvalidRequest.

A copy of the raw `/settings` JSON from 2026-07-05 lives in the session notes; refetch it
rather than trusting a stale copy — fees and direction config are operator-tunable.
