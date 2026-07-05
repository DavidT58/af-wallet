# Apex Fusion Wallet

Open-source wallet for the [Apex Fusion](https://apexfusion.org) ecosystem — **Prime**, **Vector**, **Nexus**, and **Base** — with native cross-chain bridging via [Skyline](https://skylinebridge.tech) as its core feature.

Ships as a Chrome extension (Manifest V3) and a pure web app from a single codebase.

## Architecture

```
wallet/
├── packages/core/       # Browser-safe wallet engine: keys, vault, chains, bridge client
├── packages/ui/         # Shared React component library
├── apps/extension/      # Chrome MV3 extension (WXT)
├── apps/web/            # Web app (Vite PWA)
└── backend/             # Thin Go data-plane service (chain reads, submits, Skyline proxy, prices)
```

Design principles:

- **One mnemonic, every chain.** CIP-1852 derivation for the Cardano-style chains (Prime/Vector, restore-compatible with Eternl), BIP-44/60 for the EVM chains (Nexus/Base, restore-compatible with MetaMask). Keys never leave the client.
- **Unified multi-chain dashboard.** No "active chain" switcher — chain is a badge on every asset, address, and transaction.
- **Bridging is a first-class flow**, not an embedded website: quote → build (Skyline Web API) → sign locally → submit → live status tracking.
- **Thin, self-hostable backend.** The client speaks only to the Go backend; all chain upstreams (Ogmios, Blockfrost-compatible indexers, EVM RPCs) are configurable, so anyone can point the wallet at their own infrastructure.

## Development

Requires Node 22, pnpm 9, and Go 1.23 (on NixOS: `nix-shell`).

```sh
pnpm install
pnpm typecheck && pnpm test && pnpm build

# web app
pnpm dev:web

# extension (load .output/chrome-mv3 as unpacked extension)
pnpm dev:ext

# backend
cd backend
go run ./cmd/walletd -config config.example.yaml
```

## Status

Early scaffold (phase 0). See plans in the repo issues/PRs as development progresses.

## License

[MIT](LICENSE)
