import { IndexedDBStorageAdapter } from "@af-wallet/core";
import { WalletApp } from "@af-wallet/ui";

const mainStore = new IndexedDBStorageAdapter();
const defaultBackendUrl =
  localStorage.getItem("afw.backendUrl") ?? "http://localhost:8080";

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
