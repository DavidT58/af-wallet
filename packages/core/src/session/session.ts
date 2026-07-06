import { deriveCardanoWallet } from "../keys/cardano";
import { deriveEvmAddress } from "../keys/evm";
import { unlockVault } from "../vault/vault";
import { WalletStore, type Account } from "./wallet-store";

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
      if (existing) return existing;
      const account = await deriveAccountMeta(mnemonic, index);
      accounts.push(account);
      accounts.sort((a, b) => a.index - b.index);
      await wallet.saveAccounts(accounts);
      return account;
    },
  };
}
