import { IndexedDBStorageAdapter } from "@af-wallet/core";
import { WalletApp } from "@af-wallet/ui";

const mainStore = new IndexedDBStorageAdapter();
// Default only: once the user saves a backend URL in Settings, the persisted
// wallet-store value wins (WalletApp reads it on boot).
const defaultBackendUrl =
  import.meta.env.VITE_BACKEND_URL ??
  localStorage.getItem("afw.backendUrl") ??
  "http://localhost:8080";

export function App() {
  // No sessionStore on the web: the unlocked session lives (and dies) with
  // the page itself.
  return (
    <WalletApp
      store={mainStore}
      sessionStore={null}
      defaultBackendUrl={defaultBackendUrl}
    />
  );
}
