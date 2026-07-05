/**
 * CIP-1852 derivation for the Cardano-style chains (Prime and Vector).
 *
 * Both chains use the mainnet address prefix (`addr1`), so one account
 * yields the *identical* address on Prime and Vector — the UI must always
 * pair an address with its chain badge.
 *
 * Derivation is delegated to Lucid Evolution (Icarus/BIP32-Ed25519,
 * payment path m/1852'/1815'/{account}'/0/0, stake path .../2/0), which
 * keeps us restore-compatible with Eternl. The import is dynamic so the
 * CML WASM blob stays out of bundles that never touch Cardano keys.
 */
export interface CardanoWallet {
  /** Base address (payment + stake), `addr1...` */
  address: string;
  /** Reward address, `stake1...` */
  rewardAddress: string | null;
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
  const w = walletFromSeed(mnemonic, {
    accountIndex,
    addressType: "Base",
    network: "Mainnet",
  });
  return {
    address: w.address,
    rewardAddress: w.rewardAddress ?? null,
    paymentKey: w.paymentKey,
    stakeKey: w.stakeKey ?? null,
  };
}
