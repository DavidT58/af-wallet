import type { StorageAdapter } from "./storage";

/**
 * Password-encrypted vault holding the wallet mnemonic.
 *
 * KDF: PBKDF2-SHA256 with 600k iterations (WebCrypto-native, works in MV3
 * service workers and browser tabs alike). Cipher: AES-256-GCM.
 * TODO(post-MVP): offer Argon2id via WASM as an upgraded KDF, keeping v1
 * vaults readable.
 */

const VAULT_KEY = "afw.vault.v1";
const PBKDF2_ITERATIONS = 600_000;

export class VaultError extends Error {
  constructor(
    message: string,
    readonly code: "not-found" | "bad-password" | "corrupt",
  ) {
    super(message);
    this.name = "VaultError";
  }
}

interface VaultRecord {
  v: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string; // base64
  iv: string; // base64
  ciphertext: string; // base64
}

export async function vaultExists(store: StorageAdapter): Promise<boolean> {
  return (await store.get(VAULT_KEY)) !== null;
}

export async function createVault(
  mnemonic: string,
  password: string,
  store: StorageAdapter,
): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, PBKDF2_ITERATIONS);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(mnemonic),
  );
  const record: VaultRecord = {
    v: 1,
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
  await store.set(VAULT_KEY, JSON.stringify(record));
}

export async function unlockVault(
  password: string,
  store: StorageAdapter,
): Promise<string> {
  const raw = await store.get(VAULT_KEY);
  if (raw === null) throw new VaultError("no vault stored", "not-found");

  let record: VaultRecord;
  try {
    record = JSON.parse(raw) as VaultRecord;
    if (record.v !== 1 || record.kdf !== "PBKDF2-SHA256") throw new Error();
  } catch {
    throw new VaultError("unrecognized vault format", "corrupt");
  }

  const key = await deriveKey(password, fromBase64(record.salt), record.iterations);
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(record.iv) },
      key,
      fromBase64(record.ciphertext),
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    throw new VaultError("wrong password", "bad-password");
  }
}

export async function deleteVault(store: StorageAdapter): Promise<void> {
  await store.remove(VAULT_KEY);
}

async function deriveKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
