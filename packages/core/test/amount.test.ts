import { describe, expect, it } from "vitest";
import { formatAmount, formatUsd, parseAmount } from "../src/utils/amount";

describe("parseAmount", () => {
  it("parses whole and fractional amounts exactly", () => {
    expect(parseAmount("0", 6)).toBe(0n);
    expect(parseAmount("1", 6)).toBe(1_000_000n);
    expect(parseAmount("1.5", 6)).toBe(1_500_000n);
    expect(parseAmount("123.456789", 6)).toBe(123_456_789n);
    expect(parseAmount("0.000001", 6)).toBe(1n);
  });

  it("handles '1.' and '.5'", () => {
    expect(parseAmount("1.", 6)).toBe(1_000_000n);
    expect(parseAmount(".5", 6)).toBe(500_000n);
  });

  it("handles 18-decimal amounts beyond float precision", () => {
    expect(parseAmount("1.000000000000000001", 18)).toBe(
      1_000_000_000_000_000_001n,
    );
  });

  it("handles decimals = 0", () => {
    expect(parseAmount("42", 0)).toBe(42n);
    expect(() => parseAmount("4.2", 0)).toThrow(/decimal places/);
  });

  it("trims surrounding whitespace", () => {
    expect(parseAmount(" 2.5 ", 6)).toBe(2_500_000n);
  });

  it("rejects too many fraction digits", () => {
    expect(() => parseAmount("1.1234567", 6)).toThrow(/decimal places/);
  });

  it("rejects negatives, garbage and empty input", () => {
    for (const bad of ["-1", "1e5", "abc", "", ".", "1.2.3", "1,5", "NaN"]) {
      expect(() => parseAmount(bad, 6), bad).toThrow(/invalid|decimal/);
    }
  });
});

describe("formatAmount", () => {
  it("formats exactly, trimming trailing zeros by default", () => {
    expect(formatAmount(0n, 6)).toBe("0");
    expect(formatAmount(1n, 6)).toBe("0.000001");
    expect(formatAmount(1_500_000n, 6)).toBe("1.5");
    expect(formatAmount(1_000_000n, 6)).toBe("1");
    expect(formatAmount(123_456_789n, 6)).toBe("123.456789");
  });

  it("keeps full precision with trim: false", () => {
    expect(formatAmount(1_500_000n, 6, { trim: false })).toBe("1.500000");
    expect(formatAmount(0n, 6, { trim: false })).toBe("0.000000");
  });

  it("is exact for wei-scale values (no float rounding)", () => {
    expect(formatAmount(1_000_000_000_000_000_001n, 18)).toBe(
      "1.000000000000000001",
    );
  });

  it("handles decimals = 0 and negatives", () => {
    expect(formatAmount(42n, 0)).toBe("42");
    expect(formatAmount(-1_500_000n, 6)).toBe("-1.5");
  });

  it("round-trips with parseAmount", () => {
    for (const v of [0n, 1n, 999_999n, 1_000_000n, 123_456_789_012n]) {
      expect(parseAmount(formatAmount(v, 6), 6)).toBe(v);
    }
  });
});

describe("formatUsd", () => {
  it("applies the whole-coin price at the right scale", () => {
    expect(formatUsd(2_000_000n, 6, 0.5)).toBe(1);
    expect(formatUsd(500_000_000_000_000_000n, 18, 2000)).toBe(1000);
    expect(formatUsd(0n, 6, 123)).toBe(0);
  });
});
