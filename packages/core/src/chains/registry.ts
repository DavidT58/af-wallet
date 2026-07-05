import type { ChainId, ChainInfo, Network } from "./types";

/**
 * Static, client-side chain metadata. Anything environment-dependent
 * (RPC/indexer upstreams) lives in the backend's configuration — the
 * client only ever talks to the backend.
 */
export const CHAINS: Record<ChainId, ChainInfo> = {
  prime: {
    id: "prime",
    kind: "cardano",
    name: "Prime",
    nativeSymbol: "APEX",
    nativeDecimals: 6,
    explorer: {
      testnet: "https://explorer.prime.testnet.apexfusion.org",
      // TODO(verify): Prime mainnet explorer URL
    },
  },
  vector: {
    id: "vector",
    kind: "cardano",
    name: "Vector",
    nativeSymbol: "APEX",
    nativeDecimals: 6,
    explorer: {
      testnet: "https://vector.testnet.apexscan.org",
      // TODO(verify): Vector mainnet explorer URL
    },
  },
  nexus: {
    id: "nexus",
    kind: "evm",
    name: "Nexus",
    nativeSymbol: "APEX",
    nativeDecimals: 18,
    explorer: {
      // TODO(verify): Nexus explorer URLs
    },
    evmChainId: {
      // Confirmed live via eth_chainId on rpc.nexus.{mainnet,testnet}.apexfusion.org
      mainnet: 9069,
      testnet: 9070,
    },
  },
  base: {
    id: "base",
    kind: "evm",
    name: "Base",
    nativeSymbol: "ETH",
    nativeDecimals: 18,
    explorer: {
      mainnet: "https://basescan.org",
      testnet: "https://sepolia.basescan.org",
    },
    evmChainId: {
      mainnet: 8453,
      testnet: 84532, // Base Sepolia
    },
  },
};

export const ALL_CHAIN_IDS = Object.keys(CHAINS) as ChainId[];

export function chainInfo(id: ChainId): ChainInfo {
  return CHAINS[id];
}

export function explorerTxUrl(
  id: ChainId,
  network: Network,
  txHash: string,
): string | undefined {
  const base = CHAINS[id].explorer[network];
  if (!base) return undefined;
  return CHAINS[id].kind === "evm"
    ? `${base}/tx/${txHash}`
    : `${base}/transaction/${txHash}`;
}
