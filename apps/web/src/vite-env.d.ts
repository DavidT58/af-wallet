/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Build-time default backend URL (e.g. set in Cloudflare Pages). */
  readonly VITE_BACKEND_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
