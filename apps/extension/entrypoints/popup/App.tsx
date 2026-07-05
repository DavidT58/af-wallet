import { WalletHome } from "@af-wallet/ui";

const DEFAULT_BACKEND_URL = "http://localhost:8080";

export function App() {
  // Phase 1 replaces this with a settings-backed value in chrome.storage.
  return <WalletHome backendUrl={DEFAULT_BACKEND_URL} />;
}
