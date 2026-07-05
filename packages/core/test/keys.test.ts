import { describe, expect, it } from "vitest";
import { deriveEvmAddress } from "../src/keys/evm";
import { deriveCardanoWallet } from "../src/keys/cardano";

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

  it("derives different addresses per account index", async () => {
    const a0 = await deriveCardanoWallet(MNEMONIC, 0);
    const a1 = await deriveCardanoWallet(MNEMONIC, 1);
    expect(a1.address).not.toBe(a0.address);
  });
}, 60_000);
