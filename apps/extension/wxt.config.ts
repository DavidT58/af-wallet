import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";
import wasm from "vite-plugin-wasm";

export default defineConfig({
  vite: () => ({
    plugins: [wasm(), tailwindcss()],
    build: {
      // Lucid's CML WASM module uses top-level await; MV3 targets modern
      // Chrome only.
      target: "esnext",
    },
  }),
  modules: ["@wxt-dev/module-react"],
  // Explicit imports only. NOTE (WXT 0.20.27): even with this off, the
  // unimport vite plugin stays registered and naively injects preset
  // imports for bare identifiers like `storage`/`browser` anywhere in the
  // bundle, including workspace packages — avoid those as free identifier
  // names in shared code.
  imports: false,
  manifest: {
    name: "Apex Fusion Wallet",
    description:
      "Wallet for the Apex Fusion ecosystem (Prime, Vector, Nexus, Base) with native Skyline bridging.",
    // storage: vault; alarms: bridge-status polling; notifications: bridge
    // completion alerts. dApp-connector permissions (scripting etc.) arrive
    // with the phase-3 injected providers.
    permissions: ["storage", "alarms", "notifications"],
    // Chrome's default extension-pages CSP (script-src 'self') blocks
    // WebAssembly compilation, which Lucid's CML module needs for every
    // Cardano derive/sign. `wxt dev` injects wasm-unsafe-eval itself;
    // production builds must declare it.
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
    },
  },
});
