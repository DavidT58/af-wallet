import { describe, expect, it } from "vitest";
import { BackendClient } from "../src/api/backend";
import { sendCardano } from "../src/chains/cardano/send";
import { evmChain, makeEvmWallet, sendEvmNative } from "../src/chains/evm/client";
import { IndexedDBStorageAdapter } from "../src/vault/indexeddb";

const MNEMONIC =
  "test test test test test test test test test test test junk";
const backend = new BackendClient("http://backend");

describe("evm client", () => {
  it("defines chains from the registry with backend rpc URLs", () => {
    const nexus = evmChain("nexus", "mainnet", backend.rpcUrl("mainnet", "nexus"));
    expect(nexus.id).toBe(9069);
    expect(nexus.nativeCurrency).toMatchObject({ symbol: "APEX", decimals: 18 });
    expect(nexus.rpcUrls.default.http[0]).toBe(
      "http://backend/v1/chains/mainnet/nexus/rpc",
    );
    expect(evmChain("base", "testnet", "http://x").id).toBe(84532);
  });

  it("rejects non-EVM chains", () => {
    expect(() => evmChain("vector", "mainnet", "http://x")).toThrow(/not an EVM/);
  });

  it("makeEvmWallet derives the standard account address", () => {
    const wallet = makeEvmWallet({
      mnemonic: MNEMONIC,
      accountIndex: 0,
      network: "testnet",
      chain: "nexus",
      backend,
    });
    expect(wallet.address).toBe("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266");
    expect(wallet.walletClient.chain.id).toBe(9070);
  });

  it("sendEvmNative validates the recipient before any network call", async () => {
    await expect(
      sendEvmNative({
        mnemonic: MNEMONIC,
        accountIndex: 0,
        network: "testnet",
        chain: "nexus",
        backend,
        to: "not-an-address",
        wei: 1n,
      }),
    ).rejects.toThrow(/invalid EVM address/);
  });
});

describe("sendCardano input validation", () => {
  const base = {
    mnemonic: MNEMONIC,
    accountIndex: 0,
    network: "testnet" as const,
    backend,
    lovelace: 1_000_000n,
  };

  it("rejects non-addr1 recipients", async () => {
    await expect(
      sendCardano({ ...base, chain: "vector", to: "stake1xyz" }),
    ).rejects.toThrow(/addr1/);
  });

  it("rejects EVM chains", async () => {
    await expect(
      sendCardano({ ...base, chain: "nexus", to: "addr1qxwhatever" }),
    ).rejects.toThrow(/not a Cardano/);
  });
});

describe("IndexedDBStorageAdapter", () => {
  it("throws a clear error where indexedDB is unavailable", () => {
    expect(typeof indexedDB).toBe("undefined"); // node test env
    expect(() => new IndexedDBStorageAdapter()).toThrow(/IndexedDB is not available/);
  });
});
