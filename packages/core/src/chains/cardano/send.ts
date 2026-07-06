import type { BackendClient } from "../../api/backend";
import { BackendProvider } from "../../providers/backend-provider";
import { chainInfo } from "../registry";
import type { ChainId, Network } from "../types";

export interface SendCardanoParams {
  mnemonic: string;
  accountIndex: number;
  network: Network;
  chain: ChainId;
  backend: BackendClient;
  to: string;
  lovelace: bigint;
  /** Extra native assets by Lucid unit (policyHex + assetNameHex concatenated). */
  assets?: Record<string, bigint>;
}

/**
 * Build, sign and submit a simple payment on a Cardano-style chain.
 * Lucid is imported dynamically so the CML WASM blob only loads when sending.
 */
export async function sendCardano(
  params: SendCardanoParams,
): Promise<{ txHash: string }> {
  const { mnemonic, accountIndex, network, chain, backend, to, lovelace } =
    params;
  if (chainInfo(chain).kind !== "cardano") {
    throw new Error(`${chain} is not a Cardano-style chain`);
  }
  if (!to.startsWith("addr1")) {
    throw new Error(`invalid recipient address (expected addr1...): "${to}"`);
  }

  const { Lucid } = await import("@lucid-evolution/lucid");
  // Prime and Vector both use mainnet address formats.
  const lucid = await Lucid(new BackendProvider(backend, network, chain), "Mainnet");
  // fromSeed, not fromPrivateKey: spends from the same CIP-1852 base address
  // that deriveCardanoWallet reports.
  lucid.selectWallet.fromSeed(mnemonic, { accountIndex });

  const tx = await lucid
    .newTx()
    .pay.ToAddress(to, { lovelace, ...(params.assets ?? {}) })
    .complete();
  const signed = await tx.sign.withWallet().complete();
  const txHash = await signed.submit();
  return { txHash };
}
