import { describe, expect, it } from "vitest";
import { MemoryStorageAdapter } from "../src/vault/storage";
import { WalletStore, type Account, type Settings } from "../src/session/wallet-store";

const ACCOUNT: Account = {
  index: 0,
  name: "Account 1",
  cardanoAddress: "addr1qxexample",
  rewardAddress: "stake1uexample",
  cardanoTestnetAddress: "addr_test1qxexample",
  testnetRewardAddress: "stake_test1uexample",
  evmAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
};

describe("WalletStore", () => {
  it("round-trips accounts", async () => {
    const store = new WalletStore(new MemoryStorageAdapter());
    expect(await store.accounts()).toEqual([]);
    await store.saveAccounts([ACCOUNT]);
    expect(await store.accounts()).toEqual([ACCOUNT]);
  });

  it("round-trips settings, defaulting to null", async () => {
    const store = new WalletStore(new MemoryStorageAdapter());
    expect(await store.settings()).toBeNull();
    const settings: Settings = {
      backendUrl: "http://localhost:8080",
      network: "testnet",
      activeAccountIndex: 0,
    };
    await store.saveSettings(settings);
    expect(await store.settings()).toEqual(settings);
  });

  it("address book: add / list / remove", async () => {
    const store = new WalletStore(new MemoryStorageAdapter());
    expect(await store.listAddresses()).toEqual([]);

    const alice = await store.addAddress({
      label: "Alice",
      chainKind: "cardano",
      address: "addr1qxalice",
    });
    const bob = await store.addAddress({
      label: "Bob",
      chainKind: "evm",
      address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    });
    expect(alice.id).toBeTruthy();
    expect(alice.id).not.toBe(bob.id);
    expect(await store.listAddresses()).toEqual([alice, bob]);

    await store.removeAddress(alice.id);
    expect(await store.listAddresses()).toEqual([bob]);
  });

  it("uses the documented namespaced keys", async () => {
    const kv = new MemoryStorageAdapter();
    const store = new WalletStore(kv);
    await store.saveAccounts([ACCOUNT]);
    expect(await kv.get("afw.accounts.v1")).toContain("Account 1");
  });

  it("wipe removes accounts, settings and address book but nothing else", async () => {
    const kv = new MemoryStorageAdapter();
    await kv.set("afw.vault.v1", "encrypted");
    const store = new WalletStore(kv);
    await store.saveAccounts([ACCOUNT]);
    await store.saveSettings({
      backendUrl: "http://localhost:8080",
      network: "mainnet",
      activeAccountIndex: 0,
    });
    await store.addAddress({
      label: "Alice",
      chainKind: "cardano",
      address: "addr1qxalice",
    });

    await store.wipe();

    expect(await store.accounts()).toEqual([]);
    expect(await store.settings()).toBeNull();
    expect(await store.listAddresses()).toEqual([]);
    // The vault has its own delete path; wipe must not touch it.
    expect(await kv.get("afw.vault.v1")).toBe("encrypted");
  });
});
