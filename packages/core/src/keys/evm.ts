import { mnemonicToAccount, type HDAccount } from "viem/accounts";

/**
 * Standard MetaMask-compatible derivation: m/44'/60'/0'/0/{index}.
 * One EVM account is shared by Nexus and Base (and any future EVM chain).
 */
export function deriveEvmAccount(mnemonic: string, index = 0): HDAccount {
  return mnemonicToAccount(mnemonic, { addressIndex: index });
}

export function deriveEvmAddress(mnemonic: string, index = 0): `0x${string}` {
  return deriveEvmAccount(mnemonic, index).address;
}
