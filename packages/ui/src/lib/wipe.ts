import { deleteVault, type StorageAdapter } from "@af-wallet/core";

/** Mirrors core's private persistence keys, cleared on wallet deletion. */
const MAIN_STORE_KEYS = ["afw.accounts.v1", "afw.settings.v1", "afw.addressbook.v1"];
const SESSION_STORE_KEY = "afw.session.v1";

/**
 * Removes the encrypted vault and all wallet state from this device, then
 * reloads into onboarding. Funds stay on chain. Used by the Settings danger
 * zone and the forgot-password reset on the Unlock screen.
 */
export async function wipeWallet(
  mainStore: StorageAdapter,
  sessionStore: StorageAdapter | null,
): Promise<void> {
  await deleteVault(mainStore);
  await Promise.all(MAIN_STORE_KEYS.map((key) => mainStore.remove(key)));
  await sessionStore?.remove(SESSION_STORE_KEY);
  window.location.reload();
}
