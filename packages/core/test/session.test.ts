import { describe, expect, it } from "vitest";
import {
  decodeStoredSession,
  deriveAccountMeta,
  encodeStoredSession,
  unlockSession,
} from "../src/session/session";
import { WalletStore, type Account } from "../src/session/wallet-store";
import { MemoryStorageAdapter } from "../src/vault/storage";
import { createVault } from "../src/vault/vault";

const MNEMONIC =
  "test test test test test test test test test test test junk";

describe("stored session (auto-lock across popup closes)", () => {
  it("round-trips an unexpired mnemonic", () => {
    const raw = encodeStoredSession(MNEMONIC, 1_000);
    expect(decodeStoredSession(raw, 1_000)).toBe(MNEMONIC);
  });

  it("rejects an expired record", () => {
    const raw = encodeStoredSession(MNEMONIC, 1_000);
    expect(decodeStoredSession(raw, 1_001)).toBeNull();
  });

  it("rejects missing, malformed and non-mnemonic records", () => {
    expect(decodeStoredSession(null)).toBeNull();
    expect(decodeStoredSession("not json")).toBeNull();
    expect(decodeStoredSession(JSON.stringify({ mnemonic: MNEMONIC }))).toBeNull();
    // Pre-expiry format: the raw mnemonic string is not valid JSON.
    expect(decodeStoredSession(MNEMONIC)).toBeNull();
    expect(
      decodeStoredSession(
        encodeStoredSession("definitely not a bip39 phrase", Date.now() + 60_000),
      ),
    ).toBeNull();
  });
});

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
    expect(account.cardanoTestnetAddress).toMatch(/^addr_test1/);
    expect(account.testnetRewardAddress).toMatch(/^stake_test1/);
    expect(account.name).toBe("Account 1");

    // Idempotent: same object, no duplicate persisted.
    expect(await session.ensureAccount(0)).toBe(account);
    expect(await wallet.accounts()).toHaveLength(1);

    // A fresh session sees the persisted account without re-deriving.
    const again = await unlockSession("pw", wallet);
    expect(again.accounts).toEqual([account]);
  });

  it("backfills cardanoTestnetAddress on accounts persisted before the split", async () => {
    const wallet = new WalletStore(new MemoryStorageAdapter());
    await createVault(MNEMONIC, "pw", wallet.kv);
    // A pre-split account: no cardanoTestnetAddress/testnetRewardAddress.
    const legacy = {
      index: 0,
      name: "Old account",
      cardanoAddress: "addr1qxlegacy",
      rewardAddress: null,
      evmAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    };
    await wallet.saveAccounts([legacy as unknown as Account]);

    const session = await unlockSession("pw", wallet);
    const account = await session.ensureAccount(0);
    expect(account.cardanoTestnetAddress).toMatch(/^addr_test1/);
    expect(account.testnetRewardAddress).toMatch(/^stake_test1/);
    // Existing metadata is preserved, not re-derived.
    expect(account.name).toBe("Old account");
    expect(account.cardanoAddress).toBe("addr1qxlegacy");

    // The backfill is persisted, so the next unlock sees it directly.
    const persisted = await wallet.accounts();
    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.cardanoTestnetAddress).toBe(
      account.cardanoTestnetAddress,
    );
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
