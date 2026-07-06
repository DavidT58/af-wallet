import type { BackendClient, ParsedAsset, UsdPrices } from "../api/backend";
import { ALL_CHAIN_IDS, chainInfo } from "../chains/registry";
import type { ChainId, Network } from "../chains/types";
import { addressFor } from "../keys/cardano";
import type { Account } from "../session/wallet-store";
import { formatUsd } from "../utils/amount";

export interface PortfolioEntry {
  chain: ChainId;
  /** Native balance in the chain's smallest unit; null when the query failed. */
  native: bigint | null;
  assets: ParsedAsset[];
  error?: string;
}

/**
 * Balances for one account across all chains. Failing chains (e.g. Prime
 * upstreams not configured yet → 503) become error entries, never rejections.
 */
export async function fetchPortfolio(
  backend: BackendClient,
  network: Network,
  account: Account,
): Promise<PortfolioEntry[]> {
  const results = await Promise.allSettled(
    // async wrapper: a sync throw from addressFor (e.g. legacy account not
    // yet backfilled) degrades to an error entry like any backend failure.
    ALL_CHAIN_IDS.map(async (chain) =>
      backend.balance(network, chain, addressFor(account, chain, network)),
    ),
  );
  return ALL_CHAIN_IDS.map((chain, i) => {
    const result = results[i]!;
    return result.status === "fulfilled"
      ? { chain, native: result.value.native, assets: result.value.assets }
      : {
          chain,
          native: null,
          assets: [],
          error:
            result.reason instanceof Error
              ? result.reason.message
              : String(result.reason),
        };
  });
}

export function fetchPrices(backend: BackendClient): Promise<UsdPrices> {
  return backend.prices();
}

/** Total USD value of the native balances (non-native assets are unpriced). */
export function portfolioUsd(
  entries: PortfolioEntry[],
  prices: UsdPrices,
): number {
  let total = 0;
  for (const entry of entries) {
    if (entry.native === null) continue;
    const info = chainInfo(entry.chain);
    const usdPerWhole =
      info.nativeSymbol === "ETH" ? prices.ethUsd : prices.apexUsd;
    total += formatUsd(entry.native, info.nativeDecimals, usdPerWhole);
  }
  return total;
}
