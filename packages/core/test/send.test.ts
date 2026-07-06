import { describe, expect, it } from "vitest";
import { BackendClient } from "../src/api/backend";
import { sendCardano } from "../src/chains/cardano/send";

// Recipient validation runs before any network or WASM work, so a dead
// backend URL is fine — every case below must reject during validation.
const BASE = {
  mnemonic: "test test test test test test test test test test test junk",
  accountIndex: 0,
  backend: new BackendClient("http://backend.invalid"),
  lovelace: 1_000_000n,
};

const ADDR1 = "addr1vqy6xe2n43dl3ks5ul602e7ynccvugncgh3p9sd448rd6yc0w9nz9";
const ADDR_TEST1 =
  "addr_test1vqy6xe2n43dl3ks5ul602e7ynccvugncgh3p9sd448rd6ycly2ws7";

describe("sendCardano recipient validation", () => {
  it("prime testnet requires addr_test1", async () => {
    await expect(
      sendCardano({ ...BASE, network: "testnet", chain: "prime", to: ADDR1 }),
    ).rejects.toThrow(/expected addr_test1/);
  });

  it("prime mainnet requires addr1", async () => {
    await expect(
      sendCardano({ ...BASE, network: "mainnet", chain: "prime", to: ADDR_TEST1 }),
    ).rejects.toThrow(/expected addr1\.\.\./);
  });

  it("vector requires addr1 on both networks", async () => {
    for (const network of ["mainnet", "testnet"] as const) {
      await expect(
        sendCardano({ ...BASE, network, chain: "vector", to: ADDR_TEST1 }),
      ).rejects.toThrow(/expected addr1\.\.\./);
    }
  });

  it("rejects EVM chains outright", async () => {
    await expect(
      sendCardano({ ...BASE, network: "testnet", chain: "nexus", to: ADDR1 }),
    ).rejects.toThrow(/not a Cardano-style chain/);
  });
});
