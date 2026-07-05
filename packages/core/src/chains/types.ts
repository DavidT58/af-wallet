export type ChainId = "prime" | "vector" | "nexus" | "base";

export type Network = "mainnet" | "testnet";

/** Cardano-style UTxO chains vs EVM account chains. */
export type ChainKind = "cardano" | "evm";

export interface ChainInfo {
  id: ChainId;
  kind: ChainKind;
  name: string;
  /** Native currency ticker as displayed in the UI. */
  nativeSymbol: string;
  /** Decimals of the native currency (6 = lovelace-style, 18 = wei-style). */
  nativeDecimals: number;
  /** Explorer base URLs per network, for linking txs/addresses. */
  explorer: Partial<Record<Network, string>>;
  /** EVM chain IDs per network; only present when kind === "evm". */
  evmChainId?: Partial<Record<Network, number>>;
}
