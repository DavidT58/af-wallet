import { WalletHome } from "@af-wallet/ui";

const DEFAULT_BACKEND_URL = "http://localhost:8080";

export function App() {
  const backendUrl =
    localStorage.getItem("afw.backendUrl") ?? DEFAULT_BACKEND_URL;
  return <WalletHome backendUrl={backendUrl} />;
}
