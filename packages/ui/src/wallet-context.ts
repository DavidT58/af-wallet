import { createContext, useContext } from "react";
import type {
  Account,
  BackendClient,
  Network,
  StorageAdapter,
  WalletStore,
} from "@af-wallet/core";

export interface WalletCtxValue {
  /** Client for the walletd backend at the current settings.backendUrl. */
  backend: BackendClient;
  network: Network;
  /** Switches network and persists it to settings. */
  setNetwork: (network: Network) => void;
  /** Decrypted wallet, or null while locked / onboarding. */
  session: { mnemonic: string } | null;
  /**
   * Called by Unlock/Onboarding with the decrypted mnemonic once the vault
   * has been opened (unlockVault) or created (createVault). Ensures account 0
   * exists, persists the session to sessionStore (if any) and shows Main.
   */
  unlock: (mnemonic: string) => void;
  /** Active account; null only until accounts have loaded. */
  account: Account | null;
  accounts: Account[];
  /** Switches the active account and persists the choice to settings. */
  setActiveAccount: (index: number) => void;
  /** Derives the next account index, persists it and makes it active. */
  addAccount: () => Promise<void>;
  /** Accounts / settings / address-book persistence (wraps mainStore). */
  walletStore: WalletStore;
  /** Persistent adapter backing the vault and walletStore. */
  mainStore: StorageAdapter;
  /** Ephemeral session persistence (extension popup only), or null. */
  sessionStore: StorageAdapter | null;
  /** Clears the session and returns to the Unlock screen. */
  lock: () => void;
  /**
   * Monotonic counter. Data-fetching screens should include it in their
   * effect deps; mutating screens call bumpRefresh() after a successful
   * action (send, settings change, ...). WalletApp also re-reads
   * settings (backendUrl, network) from walletStore on every bump.
   */
  refreshNonce: number;
  bumpRefresh: () => void;
}

export const WalletContext = createContext<WalletCtxValue | null>(null);

export function useWalletCtx(): WalletCtxValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWalletCtx must be used inside <WalletApp>");
  return ctx;
}
