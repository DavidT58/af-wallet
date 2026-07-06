import { chainInfo } from "../chains/registry";
import type { ChainId, Network } from "../chains/types";
import type { Account } from "../session/wallet-store";

/**
 * CIP-1852 derivation for the Cardano-style chains (Prime and Vector).
 *
 * Address flags are asymmetric: Vector (both networks) and Prime mainnet
 * use the mainnet flag (`addr1...`), but Prime *testnet* uses the real
 * testnet flag (`addr_test1...`). Same keys, different address header —
 * so every account carries both flavors and callers pick one with
 * `addressFor` / `cardanoNetworkFor`.
 *
 * Derivation is delegated to Lucid Evolution (Icarus/BIP32-Ed25519,
 * payment path m/1852'/1815'/{account}'/0/0, stake path .../2/0), which
 * keeps us restore-compatible with Eternl. The import is dynamic so the
 * CML WASM blob stays out of bundles that never touch Cardano keys.
 */
export interface CardanoWallet {
  /** Mainnet-flag base address (payment + stake), `addr1...` */
  address: string;
  /** Mainnet-flag reward address, `stake1...` */
  rewardAddress: string | null;
  /** Testnet-flag base address, `addr_test1...` (Prime testnet). */
  testnetAddress: string;
  /** Testnet-flag reward address, `stake_test1...` */
  testnetRewardAddress: string | null;
  /** Payment signing key (bech32 `ed25519e_sk...`), keep in memory only. */
  paymentKey: string;
  /** Stake signing key, needed later for delegation certificates. */
  stakeKey: string | null;
}

export async function deriveCardanoWallet(
  mnemonic: string,
  accountIndex = 0,
): Promise<CardanoWallet> {
  const { walletFromSeed } = await import("@lucid-evolution/lucid");
  const options = { accountIndex, addressType: "Base" as const };
  // Same keys either way; the network only changes the address header.
  const main = walletFromSeed(mnemonic, { ...options, network: "Mainnet" });
  const test = walletFromSeed(mnemonic, { ...options, network: "Preprod" });
  return {
    address: main.address,
    rewardAddress: main.rewardAddress ?? null,
    testnetAddress: test.address,
    testnetRewardAddress: test.rewardAddress ?? null,
    paymentKey: main.paymentKey,
    stakeKey: main.stakeKey ?? null,
  };
}

/** The two Lucid network tags we actually use (Preprod ⇒ network id 0). */
export type CardanoNetwork = "Mainnet" | "Preprod";

/**
 * Which Cardano network flag a (chain, network) pair uses:
 * Prime testnet is the only testnet-flag chain; everything else is
 * mainnet-flag (Vector both networks, Prime mainnet).
 */
export function cardanoNetworkFor(
  chain: ChainId,
  network: Network,
): CardanoNetwork {
  return chain === "prime" && network === "testnet" ? "Preprod" : "Mainnet";
}

/** The account's address on the given chain+network (any chain kind). */
export function addressFor(
  account: Account,
  chain: ChainId,
  network: Network,
): string {
  if (chainInfo(chain).kind === "evm") return account.evmAddress;
  if (cardanoNetworkFor(chain, network) === "Preprod") {
    if (!account.cardanoTestnetAddress) {
      // Accounts persisted before the testnet-address split; ensureAccount
      // backfills the field on unlock.
      throw new Error(
        `account ${account.index} has no testnet address yet — unlock again to derive it`,
      );
    }
    return account.cardanoTestnetAddress;
  }
  return account.cardanoAddress;
}
