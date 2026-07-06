/**
 * Exact decimal-string <-> bigint conversions for on-chain amounts.
 * No floats anywhere except the final USD estimate.
 */

const AMOUNT_RE = /^(\d*)\.?(\d*)$/;

/**
 * Parse user input like "1.5" into the chain's smallest unit.
 * Rejects negatives, exponents, and more fraction digits than `decimals`.
 */
export function parseAmount(text: string, decimals: number): bigint {
  const match = AMOUNT_RE.exec(text.trim());
  if (!match || (match[1] === "" && match[2] === "")) {
    throw new Error(`invalid amount: "${text}"`);
  }
  const whole = match[1] ?? "";
  const frac = match[2] ?? "";
  if (frac.length > decimals) {
    throw new Error(`too many decimal places (max ${decimals}): "${text}"`);
  }
  return (
    BigInt(whole === "" ? "0" : whole) * 10n ** BigInt(decimals) +
    BigInt(frac === "" ? "0" : frac.padEnd(decimals, "0"))
  );
}

/**
 * Format a smallest-unit amount as an exact decimal string.
 * `trim` (default true) strips trailing fraction zeros ("1.5" not "1.500000").
 */
export function formatAmount(
  value: bigint,
  decimals: number,
  opts: { trim?: boolean } = {},
): string {
  const trim = opts.trim ?? true;
  const neg = value < 0n;
  const digits = (neg ? -value : value).toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  let frac = decimals > 0 ? digits.slice(digits.length - decimals) : "";
  if (trim) frac = frac.replace(/0+$/, "");
  const out = frac === "" ? whole : `${whole}.${frac}`;
  return neg ? `-${out}` : out;
}

/** USD estimate of a smallest-unit amount, given the price of one whole coin. */
export function formatUsd(
  value: bigint,
  decimals: number,
  usdPerWhole: number,
): number {
  return Number(formatAmount(value, decimals, { trim: false })) * usdPerWhole;
}
