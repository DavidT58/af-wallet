import { deriveCardanoWallet } from "../keys/cardano";
import { deriveEvmAddress } from "../keys/evm";
import { validateMnemonic } from "../keys/mnemonic";
import { unlockVault } from "../vault/vault";
import { WalletStore, type Account } from "./wallet-store";

/**
 * Serialized form of an unlocked session parked in ephemeral storage
 * (chrome.storage.session). The expiry enforces the inactivity auto-lock
 * across popup closes — the popup document rarely lives 15 minutes, but
 * the browser session can live for days.
 */
export function encodeStoredSession(
  mnemonic: string,
  expiresAt: number,
): string {
  return JSON.stringify({ mnemonic, expiresAt });
}

/** The stored mnemonic, or null when missing, malformed, invalid or expired. */
export function decodeStoredSession(
  raw: string | null,
  now = Date.now(),
): string | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const { mnemonic, expiresAt } = parsed;
    if (typeof mnemonic !== "string" || typeof expiresAt !== "number") {
      return null;
    }
    if (now > expiresAt || !validateMnemonic(mnemonic)) return null;
    return mnemonic;
  } catch {
    return null;
  }
}

/** Derive the public metadata for one account index (also used by onboarding). */
export async function deriveAccountMeta(
  mnemonic: string,
  index: number,
  name?: string,
): Promise<Account> {
  const cardano = await deriveCardanoWallet(mnemonic, index);
  return {
    index,
    name: name ?? `Account ${index + 1}`,
    cardanoAddress: cardano.address,
    rewardAddress: cardano.rewardAddress,
    cardanoTestnetAddress: cardano.testnetAddress,
    testnetRewardAddress: cardano.testnetRewardAddress,
    evmAddress: deriveEvmAddress(mnemonic, index),
  };
}

/** An unlocked wallet: the decrypted mnemonic plus known accounts. */
export interface WalletSession {
  mnemonic: string;
  accounts: Account[];
  /** Return the account at `index`, deriving and persisting it if new. */
  ensureAccount(index: number): Promise<Account>;
}

export async function unlockSession(
  password: string,
  wallet: WalletStore,
): Promise<WalletSession> {
  const mnemonic = await unlockVault(password, wallet.kv);
  const accounts = await wallet.accounts();
  return {
    mnemonic,
    accounts,
    async ensureAccount(index: number): Promise<Account> {
      const existing = accounts.find((a) => a.index === index);
      if (existing?.cardanoTestnetAddress) return existing;
      if (existing) {
        // Persisted before the testnet-address split: backfill in place.
        const cardano = await deriveCardanoWallet(mnemonic, index);
        existing.cardanoTestnetAddress = cardano.testnetAddress;
        existing.testnetRewardAddress = cardano.testnetRewardAddress;
        await wallet.saveAccounts(accounts);
        return existing;
      }
      const account = await deriveAccountMeta(mnemonic, index);
      accounts.push(account);
      accounts.sort((a, b) => a.index - b.index);
      await wallet.saveAccounts(accounts);
      return account;
    },
  };
}
