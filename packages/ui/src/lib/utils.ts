import { deleteVault, type StorageAdapter, type WalletStore } from "@af-wallet/core";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Mnemonic (with expiry) parked in the ephemeral session store while unlocked. */
export const SESSION_KEY = "afw.session.v1";

/**
 * Remove the vault and every other trace of the wallet from this device,
 * then reload into onboarding. Shared by Settings' delete flow and the
 * Unlock screen's forgot-password reset.
 */
export async function wipeWallet(
  walletStore: WalletStore,
  sessionStore: StorageAdapter | null,
): Promise<void> {
  await deleteVault(walletStore.kv);
  await walletStore.wipe();
  await sessionStore?.remove(SESSION_KEY);
  window.location.reload();
}
