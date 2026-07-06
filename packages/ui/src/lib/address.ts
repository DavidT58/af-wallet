import {
  addressFor,
  cardanoNetworkFor,
  type Account,
  type ChainId,
  type Network,
} from "@af-wallet/core";

/**
 * `addressFor`, but null instead of a throw for accounts persisted before
 * the Prime-testnet address split (the missing addr_test1 fields are
 * backfilled on unlock) — callers render a skeleton until then.
 */
export function addressForOrNull(
  account: Account,
  chain: ChainId,
  network: Network,
): string | null {
  try {
    return addressFor(account, chain, network);
  } catch {
    return null;
  }
}

/** Bech32 prefix a cardano address must have on this chain + network. */
export function cardanoAddressPrefix(
  chain: ChainId,
  network: Network,
): "addr1" | "addr_test1" {
  return cardanoNetworkFor(chain, network) === "Preprod" ? "addr_test1" : "addr1";
}
