import { WalletApp } from "@af-wallet/ui";
import {
  ChromeSessionStorageAdapter,
  ChromeStorageAdapter,
} from "./chrome-storage";

const mainStore = new ChromeStorageAdapter();
const sessionStore = new ChromeSessionStorageAdapter();

export function App() {
  return (
    <WalletApp
      store={mainStore}
      sessionStore={sessionStore}
      defaultBackendUrl="http://localhost:8080"
    />
  );
}
