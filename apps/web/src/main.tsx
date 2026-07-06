import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@af-wallet/ui/styles.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
