import { describe, expect, it } from "vitest";
import { deriveAccountMeta, unlockSession } from "../src/session/session";
import { WalletStore } from "../src/session/wallet-store";
import { MemoryStorageAdapter } from "../src/vault/storage";
import { createVault } from "../src/vault/vault";

const MNEMONIC =
  "test test test test test test test test test test test junk";

describe("session", () => {
  it("unlocks the vault and derives accounts on demand", async () => {
    const wallet = new WalletStore(new MemoryStorageAdapter());
    await createVault(MNEMONIC, "pw", wallet.kv);

    const session = await unlockSession("pw", wallet);
    expect(session.mnemonic).toBe(MNEMONIC);
    expect(session.accounts).toEqual([]);

    const account = await session.ensureAccount(0);
    expect(account.evmAddress).toBe(
      "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    );
    expect(account.cardanoAddress).toMatch(/^addr1/);
    expect(account.rewardAddress).toMatch(/^stake1/);
    expect(account.name).toBe("Account 1");

    // Idempotent: same object, no duplicate persisted.
    expect(await session.ensureAccount(0)).toBe(account);
    expect(await wallet.accounts()).toHaveLength(1);

    // A fresh session sees the persisted account without re-deriving.
    const again = await unlockSession("pw", wallet);
    expect(again.accounts).toEqual([account]);
  });

  it("rejects a wrong password", async () => {
    const wallet = new WalletStore(new MemoryStorageAdapter());
    await createVault(MNEMONIC, "pw", wallet.kv);
    await expect(unlockSession("nope", wallet)).rejects.toMatchObject({
      code: "bad-password",
    });
  });

  it("deriveAccountMeta names accounts 1-based and honors overrides", async () => {
    const meta = await deriveAccountMeta(MNEMONIC, 1, "Trading");
    expect(meta.index).toBe(1);
    expect(meta.name).toBe("Trading");
    expect(meta.evmAddress).toBe(
      "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    );
  });
}, 120_000);
