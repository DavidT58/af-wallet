import type { StorageAdapter } from "./storage";

const DB_NAME = "afw";
const STORE_NAME = "kv";

/** StorageAdapter over IndexedDB, for the web app (extension uses chrome.storage). */
export class IndexedDBStorageAdapter implements StorageAdapter {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor() {
    if (typeof indexedDB === "undefined") {
      throw new Error(
        "IndexedDB is not available in this environment; use another StorageAdapter",
      );
    }
  }

  async get(key: string): Promise<string | null> {
    const db = await this.open();
    const value = await asPromise<unknown>(
      db.transaction(STORE_NAME).objectStore(STORE_NAME).get(key),
    );
    return typeof value === "string" ? value : null;
  }

  async set(key: string, value: string): Promise<void> {
    const db = await this.open();
    await asPromise(
      db
        .transaction(STORE_NAME, "readwrite")
        .objectStore(STORE_NAME)
        .put(value, key),
    );
  }

  async remove(key: string): Promise<void> {
    const db = await this.open();
    await asPromise(
      db
        .transaction(STORE_NAME, "readwrite")
        .objectStore(STORE_NAME)
        .delete(key),
    );
  }

  private open(): Promise<IDBDatabase> {
    this.dbPromise ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("failed to open IndexedDB"));
    });
    return this.dbPromise;
  }
}

function asPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}
