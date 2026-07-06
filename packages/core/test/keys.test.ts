import { describe, expect, it } from "vitest";
import { deriveEvmAddress } from "../src/keys/evm";
import {
  addressFor,
  cardanoNetworkFor,
  deriveCardanoWallet,
} from "../src/keys/cardano";
import type { Account } from "../src/session/wallet-store";

const MNEMONIC =
  "test test test test test test test test test test test junk";

describe("EVM derivation (BIP-44 m/44'/60'/0'/0/x)", () => {
  it("matches the well-known MetaMask/anvil vector at index 0", () => {
    // Canonical first account of the standard test mnemonic.
    expect(deriveEvmAddress(MNEMONIC, 0)).toBe(
      "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    );
  });

  it("derives distinct addresses per index", () => {
    expect(deriveEvmAddress(MNEMONIC, 1)).toBe(
      "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    );
  });
});

describe("Cardano-style derivation (CIP-1852, Prime/Vector)", () => {
  it("derives a deterministic addr1 base address and stake1 reward address", async () => {
    const w1 = await deriveCardanoWallet(MNEMONIC, 0);
    const w2 = await deriveCardanoWallet(MNEMONIC, 0);
    expect(w1.address).toMatch(/^addr1/);
    expect(w1.rewardAddress).toMatch(/^stake1/);
    expect(w1.paymentKey).toBeTruthy();
    expect(w2.address).toBe(w1.address);
  });

  it("derives both address flavors from the same keys, deterministic and distinct", async () => {
    const w1 = await deriveCardanoWallet(MNEMONIC, 0);
    const w2 = await deriveCardanoWallet(MNEMONIC, 0);
    expect(w1.testnetAddress).toMatch(/^addr_test1/);
    expect(w1.testnetRewardAddress).toMatch(/^stake_test1/);
    expect(w1.testnetAddress).not.toBe(w1.address);
    expect(w2.testnetAddress).toBe(w1.testnetAddress);
  });

  it("derives different addresses per account index", async () => {
    const a0 = await deriveCardanoWallet(MNEMONIC, 0);
    const a1 = await deriveCardanoWallet(MNEMONIC, 1);
    expect(a1.address).not.toBe(a0.address);
    expect(a1.testnetAddress).not.toBe(a0.testnetAddress);
  });
}, 60_000);

describe("cardanoNetworkFor / addressFor (chain × network matrix)", () => {
  const ACCOUNT: Account = {
    index: 0,
    name: "Account 1",
    cardanoAddress: "addr1qxmainnetflag",
    rewardAddress: null,
    cardanoTestnetAddress: "addr_test1qxtestnetflag",
    testnetRewardAddress: null,
    evmAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  };

  it("only Prime testnet is testnet-flag", () => {
    expect(cardanoNetworkFor("prime", "testnet")).toBe("Preprod");
    expect(cardanoNetworkFor("prime", "mainnet")).toBe("Mainnet");
    expect(cardanoNetworkFor("vector", "testnet")).toBe("Mainnet");
    expect(cardanoNetworkFor("vector", "mainnet")).toBe("Mainnet");
  });

  it("resolves the right address for all 4 chains on both networks", () => {
    expect(addressFor(ACCOUNT, "prime", "testnet")).toBe(
      ACCOUNT.cardanoTestnetAddress,
    );
    expect(addressFor(ACCOUNT, "prime", "mainnet")).toBe(ACCOUNT.cardanoAddress);
    expect(addressFor(ACCOUNT, "vector", "testnet")).toBe(ACCOUNT.cardanoAddress);
    expect(addressFor(ACCOUNT, "vector", "mainnet")).toBe(ACCOUNT.cardanoAddress);
    for (const network of ["mainnet", "testnet"] as const) {
      expect(addressFor(ACCOUNT, "nexus", network)).toBe(ACCOUNT.evmAddress);
      expect(addressFor(ACCOUNT, "base", network)).toBe(ACCOUNT.evmAddress);
    }
  });

  it("throws clearly for prime testnet on a legacy account missing the field", () => {
    const legacy = { ...ACCOUNT, cardanoTestnetAddress: undefined };
    expect(() => addressFor(legacy as unknown as Account, "prime", "testnet"))
      .toThrow(/no testnet address/);
    // Mainnet-flag lookups on the same legacy account still work.
    expect(addressFor(legacy as unknown as Account, "vector", "testnet")).toBe(
      ACCOUNT.cardanoAddress,
    );
  });
});
