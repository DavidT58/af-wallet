import { describe, expect, it } from "vitest";
import { MemoryStorageAdapter } from "../src/vault/storage";
import { createVault, deleteVault, unlockVault, VaultError, vaultExists } from "../src/vault/vault";

const MNEMONIC =
  "test test test test test test test test test test test junk";

describe("vault", () => {
  it("round-trips a mnemonic through create/unlock", async () => {
    const storage = new MemoryStorageAdapter();
    await createVault(MNEMONIC, "hunter2!", storage);
    expect(await vaultExists(storage)).toBe(true);
    expect(await unlockVault("hunter2!", storage)).toBe(MNEMONIC);
  });

  it("rejects a wrong password", async () => {
    const storage = new MemoryStorageAdapter();
    await createVault(MNEMONIC, "correct", storage);
    await expect(unlockVault("incorrect", storage)).rejects.toMatchObject({
      name: "VaultError",
      code: "bad-password",
    });
  });

  it("reports a missing vault distinctly", async () => {
    const storage = new MemoryStorageAdapter();
    await expect(unlockVault("whatever", storage)).rejects.toMatchObject({
      code: "not-found",
    });
  });

  it("reports corrupt vault data distinctly", async () => {
    const storage = new MemoryStorageAdapter();
    await storage.set("afw.vault.v1", "{malformed");
    await expect(unlockVault("whatever", storage)).rejects.toMatchObject({
      code: "corrupt",
    });
  });

  it("deletes", async () => {
    const storage = new MemoryStorageAdapter();
    await createVault(MNEMONIC, "pw", storage);
    await deleteVault(storage);
    expect(await vaultExists(storage)).toBe(false);
    expect(VaultError).toBeDefined();
  });
}, 30_000);
