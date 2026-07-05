import { generateMnemonic as scureGenerate, validateMnemonic as scureValidate } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";

export type MnemonicLength = 12 | 15 | 18 | 21 | 24;

const STRENGTH_BITS: Record<MnemonicLength, number> = {
  12: 128,
  15: 160,
  18: 192,
  21: 224,
  24: 256,
};

export function generateMnemonic(words: MnemonicLength = 24): string {
  return scureGenerate(wordlist, STRENGTH_BITS[words]);
}

export function validateMnemonic(mnemonic: string): boolean {
  return scureValidate(normalizeMnemonic(mnemonic), wordlist);
}

/** Collapse whitespace and lowercase, so pasted phrases validate reliably. */
export function normalizeMnemonic(mnemonic: string): string {
  return mnemonic.trim().toLowerCase().split(/\s+/).join(" ");
}
