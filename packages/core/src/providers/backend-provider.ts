import type {
  Credential,
  Delegation,
  EvalRedeemer,
  ProtocolParameters,
  Provider,
  RedeemerTag,
  UTxO,
  Unit,
} from "@lucid-evolution/lucid";
import type { BackendClient, BackendUtxo } from "../api/backend";
import type { ChainId, Network } from "../chains/types";

/**
 * Lucid Evolution Provider backed by the wallet backend for one
 * (network, cardano chain) pair. All imports from Lucid are type-only,
 * so this module never loads the CML WASM blob.
 */

/** The subset of the verbatim Ogmios v6 protocolParameters result we map. */
interface OgmiosProtocolParameters {
  minFeeCoefficient: number;
  minFeeConstant: LovelaceBox;
  minFeeReferenceScripts?: { base: number };
  maxTransactionSize: { bytes: number };
  maxValueSize?: { bytes: number };
  stakeCredentialDeposit: LovelaceBox;
  stakePoolDeposit: LovelaceBox;
  minUtxoDepositCoefficient: number;
  plutusCostModels?: Record<string, number[]>;
  scriptExecutionPrices?: { memory: string; cpu: string };
  maxExecutionUnitsPerTransaction?: { memory: number; cpu: number };
  collateralPercentage?: number;
  maxCollateralInputs?: number;
  delegateRepresentativeDeposit?: LovelaceBox;
  governanceActionDeposit?: LovelaceBox;
}

interface LovelaceBox {
  ada: { lovelace: number };
}

/** Ogmios evaluateTransaction result entry (returned verbatim by the backend). */
interface OgmiosEvalItem {
  validator: { index: number; purpose: string };
  budget: { memory: number; cpu: number };
}

const AWAIT_TX_TIMEOUT_MS = 120_000;

export class BackendProvider implements Provider {
  constructor(
    private readonly backend: BackendClient,
    private readonly network: Network,
    private readonly chain: ChainId,
  ) {}

  async getProtocolParameters(): Promise<ProtocolParameters> {
    const params = await this.backend.params(this.network, this.chain);
    if (!params.cardano) {
      throw new Error(`no cardano protocol parameters for chain ${this.chain}`);
    }
    return ogmiosToProtocolParameters(
      params.cardano as unknown as OgmiosProtocolParameters,
    );
  }

  async getUtxos(addressOrCredential: string | Credential): Promise<UTxO[]> {
    if (typeof addressOrCredential !== "string") {
      throw new Error("credential UTxO queries are not supported by the backend");
    }
    const utxos = await this.backend.utxos(
      this.network,
      this.chain,
      addressOrCredential,
    );
    return utxos.map(backendUtxoToLucid);
  }

  async getUtxosWithUnit(
    addressOrCredential: string | Credential,
    unit: Unit,
  ): Promise<UTxO[]> {
    const utxos = await this.getUtxos(addressOrCredential);
    return utxos.filter((u) => (u.assets[unit] ?? 0n) > 0n);
  }

  async getUtxoByUnit(): Promise<UTxO> {
    // Would require a chain-wide asset index the backend does not expose.
    throw new Error("getUtxoByUnit not supported by the backend");
  }

  async getUtxosByOutRef(): Promise<UTxO[]> {
    throw new Error("getUtxosByOutRef not supported by the backend");
  }

  async getDelegation(): Promise<Delegation> {
    return { poolId: null, rewards: 0n };
  }

  async getDatum(): Promise<string> {
    throw new Error("datums not supported yet");
  }

  async awaitTx(txHash: string, checkInterval = 3000): Promise<boolean> {
    const deadline = Date.now() + AWAIT_TX_TIMEOUT_MS;
    for (;;) {
      const status = await this.backend.tx(this.network, this.chain, txHash);
      if (status.found) return true;
      if (Date.now() + checkInterval > deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, checkInterval));
    }
  }

  async submitTx(tx: string): Promise<string> {
    const { txHash } = await this.backend.submit(this.network, this.chain, tx);
    return txHash;
  }

  async evaluateTx(tx: string): Promise<EvalRedeemer[]> {
    const result = (await this.backend.evaluate(
      this.network,
      this.chain,
      tx,
    )) as OgmiosEvalItem[];
    return result.map((item) => ({
      ex_units: { mem: item.budget.memory, steps: item.budget.cpu },
      redeemer_index: item.validator.index,
      redeemer_tag: item.validator.purpose as RedeemerTag,
    }));
  }
}

/** Map the verbatim Ogmios v6 protocolParameters result to Lucid's shape. */
export function ogmiosToProtocolParameters(
  raw: OgmiosProtocolParameters,
): ProtocolParameters {
  const costModels = raw.plutusCostModels ?? {};
  return {
    minFeeA: raw.minFeeCoefficient,
    minFeeB: raw.minFeeConstant.ada.lovelace,
    maxTxSize: raw.maxTransactionSize.bytes,
    maxValSize: raw.maxValueSize?.bytes ?? 5000,
    keyDeposit: BigInt(raw.stakeCredentialDeposit.ada.lovelace),
    poolDeposit: BigInt(raw.stakePoolDeposit.ada.lovelace),
    drepDeposit: BigInt(raw.delegateRepresentativeDeposit?.ada.lovelace ?? 0),
    govActionDeposit: BigInt(raw.governanceActionDeposit?.ada.lovelace ?? 0),
    priceMem: parseFraction(raw.scriptExecutionPrices?.memory ?? "0/1"),
    priceStep: parseFraction(raw.scriptExecutionPrices?.cpu ?? "0/1"),
    maxTxExMem: BigInt(raw.maxExecutionUnitsPerTransaction?.memory ?? 0),
    maxTxExSteps: BigInt(raw.maxExecutionUnitsPerTransaction?.cpu ?? 0),
    coinsPerUtxoByte: BigInt(raw.minUtxoDepositCoefficient),
    collateralPercentage: raw.collateralPercentage ?? 150,
    maxCollateralInputs: raw.maxCollateralInputs ?? 3,
    minFeeRefScriptCostPerByte: raw.minFeeReferenceScripts?.base ?? 0,
    costModels: {
      PlutusV1: costModels["plutus:v1"] ?? [],
      PlutusV2: costModels["plutus:v2"] ?? [],
      PlutusV3: costModels["plutus:v3"] ?? [],
    },
  };
}

/** Parse an Ogmios ratio like "577/10000" to a number. */
function parseFraction(fraction: string): number {
  const [num, den] = fraction.split("/");
  const d = Number(den);
  if (num === undefined || den === undefined || !Number.isFinite(d) || d === 0) {
    throw new Error(`invalid fraction: "${fraction}"`);
  }
  return Number(num) / d;
}

/**
 * Backend UTxO → Lucid UTxO. Backend asset units are "policyHex.assetNameHex";
 * Lucid units are the two hex strings concatenated.
 */
export function backendUtxoToLucid(utxo: BackendUtxo): UTxO {
  const assets: Record<string, bigint> = {
    lovelace: BigInt(utxo.value.native),
  };
  for (const asset of utxo.value.assets) {
    assets[asset.unit.replace(".", "")] = BigInt(asset.quantity);
  }
  return {
    txHash: utxo.txHash,
    outputIndex: utxo.index,
    address: utxo.address,
    assets,
    datumHash: utxo.datumHash ?? null,
    datum: utxo.datum ?? null,
    scriptRef: null,
  };
}
