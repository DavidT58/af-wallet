// Aliased import: bare `browser`/`storage` identifiers get phantom imports
// injected by WXT's unimport plugin (see wxt.config.ts).
import { browser as webext } from "wxt/browser";
import type { StorageAdapter } from "@af-wallet/core";

type StorageArea = typeof webext.storage.local;

class AreaAdapter implements StorageAdapter {
  constructor(private readonly area: StorageArea) {}

  async get(key: string): Promise<string | null> {
    const record = await this.area.get(key);
    const value = record[key];
    return typeof value === "string" ? value : null;
  }

  async set(key: string, value: string): Promise<void> {
    await this.area.set({ [key]: value });
  }

  async remove(key: string): Promise<void> {
    await this.area.remove(key);
  }
}

/** Vault + settings persistence in chrome.storage.local. */
export class ChromeStorageAdapter extends AreaAdapter {
  constructor() {
    super(webext.storage.local);
  }
}

/**
 * Unlocked-session persistence in chrome.storage.session: survives popup
 * closes, cleared when the browser exits.
 */
export class ChromeSessionStorageAdapter extends AreaAdapter {
  constructor() {
    super(webext.storage.session);
  }
}
