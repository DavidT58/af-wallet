import type { BackendClient } from "../../api/backend";
import { cardanoNetworkFor } from "../../keys/cardano";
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
  // Prime testnet uses the testnet address flag; Vector (both networks)
  // and Prime mainnet use the mainnet flag.
  const cardanoNetwork = cardanoNetworkFor(chain, network);
  const prefix = cardanoNetwork === "Preprod" ? "addr_test1" : "addr1";
  if (!to.startsWith(prefix)) {
    throw new Error(
      `invalid recipient address for ${chainInfo(chain).name} ${network}: expected ${prefix}..., got "${to}"`,
    );
  }

  const { Lucid } = await import("@lucid-evolution/lucid");
  const lucid = await Lucid(
    new BackendProvider(backend, network, chain),
    cardanoNetwork,
  );
  // fromSeed, not fromPrivateKey: spends from the same CIP-1852 base address
  // that deriveCardanoWallet reports.
  lucid.selectWallet.fromSeed(mnemonic, { accountIndex });

  const tx = await lucid
    .newTx()
    .pay.ToAddress(to, { lovelace, ...(params.assets ?? {}) })
    // Drain-the-wallet sends leave change below the min-UTxO; burn that
    // leftover as extra fee instead of failing coin selection. The option
    // only applies once no inputs remain to cover a valid change output.
    .complete({ includeLeftoverLovelaceAsFee: true });
  const signed = await tx.sign.withWallet().complete();
  const txHash = await signed.submit();
  return { txHash };
}
