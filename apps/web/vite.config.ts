import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import wasm from "vite-plugin-wasm";

// PWA manifest/service worker (vite-plugin-pwa) lands with the phase-1 UI,
// once there are real assets and an offline story worth caching.
export default defineConfig({
  plugins: [react(), wasm(), tailwindcss()],
  build: {
    // Lucid's CML WASM module uses top-level await; wallets only target
    // evergreen browsers anyway.
    target: "esnext",
  },
});
