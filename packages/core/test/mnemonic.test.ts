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
    const m = generateMnemonic(12).split(" ");
    m[0] = m[0] === "abandon" ? "ability" : "abandon";
    expect(validateMnemonic(m.join(" "))).toBe(false);
  });

  it("normalizes whitespace and case before validating", () => {
    const m = generateMnemonic(12);
    const messy = `  ${m.toUpperCase().split(" ").join("   ")}\n`;
    expect(validateMnemonic(messy)).toBe(true);
    expect(normalizeMnemonic(messy)).toBe(m);
  });
});
