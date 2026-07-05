import { describe, expect, it } from "vitest";
import { generateMnemonic, normalizeMnemonic, validateMnemonic } from "../src/keys/mnemonic";

describe("mnemonic", () => {
  it("generates a valid 24-word phrase by default", () => {
    const m = generateMnemonic();
    expect(m.split(" ")).toHaveLength(24);
    expect(validateMnemonic(m)).toBe(true);
  });

  it("generates valid phrases at every supported length", () => {
    for (const len of [12, 15, 18, 21, 24] as const) {
      const m = generateMnemonic(len);
      expect(m.split(" ")).toHaveLength(len);
      expect(validateMnemonic(m)).toBe(true);
    }
  });

  it("rejects garbage and near-miss phrases", () => {
    expect(validateMnemonic("not a real phrase")).toBe(false);
    // The valid all-zero-entropy vector is "abandon" x11 + "about"; swapping the
    // final checksum word for "abandon" is a deterministic checksum failure.
    // (A randomly generated phrase with one word swapped still passes the 4-bit
    // checksum ~1/16 of the time, which made this test flaky.)
    expect(validateMnemonic(Array(12).fill("abandon").join(" "))).toBe(false);
  });

  it("normalizes whitespace and case before validating", () => {
    const m = generateMnemonic(12);
    const messy = `  ${m.toUpperCase().split(" ").join("   ")}\n`;
    expect(validateMnemonic(messy)).toBe(true);
    expect(normalizeMnemonic(messy)).toBe(m);
  });
});
