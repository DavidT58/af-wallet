import type { ChainId, Network } from "../chains/types";

/**
 * Client for the wallet's own Go backend — the single data plane the app
 * talks to. The base URL is user-configurable (self-hosting supported).
 *
 * All amounts cross the wire as strings (they exceed JS number range);
 * parsed types expose them as bigint.
 */

export interface ChainTip {
  chain: ChainId;
  network: Network;
  /** Block height for EVM chains, absolute slot for Cardano-style chains. */
  height: number;
  hash?: string;
}

export interface BackendHealth {
  status: "ok";
  version: string;
}

/** Asset amount as sent by the backend (quantity still a string). */
export interface RawAsset {
  /** Cardano: "<policyHex>.<assetNameHex>"; EVM chains have no native assets list. */
  unit: string;
  quantity: string;
}

export interface ParsedAsset {
  unit: string;
  quantity: bigint;
}

export interface Balance {
  /** Lovelace / wei. */
  native: bigint;
  assets: ParsedAsset[];
}

/** Cardano UTxO exactly as the backend serializes it. */
export interface BackendUtxo {
  txHash: string;
  index: number;
  address: string;
  value: {
    native: string;
    assets: RawAsset[];
  };
  datumHash?: string;
  datum?: string;
  scriptRef?: string;
}

/**
 * `/params` response: exactly one field is present depending on the chain
 * kind and the backend's upstream. `cardano` is the verbatim Ogmios v6
 * queryLedgerState/protocolParameters result; `cardanoBf` is the verbatim
 * Blockfrost `/epochs/latest/parameters` result (blockfrost-only upstreams,
 * e.g. Prime testnet).
 */
export interface ChainParams {
  cardano?: Record<string, unknown>;
  cardanoBf?: Record<string, unknown>;
  evm?: { chainId: number; gasPrice: string };
}

export interface TxStatus {
  found: boolean;
  height?: number;
  timestamp?: number;
}

export interface TxSummaryIo {
  address: string;
  native: string;
  assets?: RawAsset[];
}

export interface TxSummary {
  hash: string;
  height?: number;
  timestamp?: number;
  fee?: string;
  inputs: TxSummaryIo[];
  outputs: TxSummaryIo[];
}

export interface TxHistoryPage {
  items: TxSummary[];
  page: number;
}

export interface UsdPrices {
  apexUsd: number;
  ethUsd: number;
}

export class BackendClient {
  constructor(readonly baseUrl: string) {}

  async health(): Promise<BackendHealth> {
    return this.get("/healthz");
  }

  async tip(network: Network, chain: ChainId): Promise<ChainTip> {
    return this.get(`/v1/chains/${network}/${chain}/tip`);
  }

  async balance(
    network: Network,
    chain: ChainId,
    address: string,
  ): Promise<Balance> {
    const raw = await this.get<{ native: string; assets: RawAsset[] }>(
      `/v1/chains/${network}/${chain}/address/${address}/balance`,
    );
    return {
      native: BigInt(raw.native),
      assets: (raw.assets ?? []).map((a) => ({
        unit: a.unit,
        quantity: BigInt(a.quantity),
      })),
    };
  }

  /** Cardano-kind chains only (backend answers 400 for EVM chains). */
  async utxos(
    network: Network,
    chain: ChainId,
    address: string,
  ): Promise<BackendUtxo[]> {
    return this.get(`/v1/chains/${network}/${chain}/address/${address}/utxos`);
  }

  async params(network: Network, chain: ChainId): Promise<ChainParams> {
    return this.get(`/v1/chains/${network}/${chain}/params`);
  }

  /** Submit a signed transaction (CBOR hex for Cardano, raw tx hex for EVM). */
  async submit(
    network: Network,
    chain: ChainId,
    txHex: string,
  ): Promise<{ txHash: string }> {
    return this.post(`/v1/chains/${network}/${chain}/submit`, { tx: txHex });
  }

  /**
   * Cardano-kind only: Ogmios evaluateTransaction, JSON-RPC `result`
   * returned verbatim (array of {validator,budget} entries).
   */
  async evaluate(
    network: Network,
    chain: ChainId,
    txHex: string,
  ): Promise<unknown> {
    return this.post(`/v1/chains/${network}/${chain}/evaluate`, { tx: txHex });
  }

  async tx(network: Network, chain: ChainId, hash: string): Promise<TxStatus> {
    return this.get(`/v1/chains/${network}/${chain}/tx/${hash}`);
  }

  async txs(
    network: Network,
    chain: ChainId,
    address: string,
    page = 1,
  ): Promise<TxHistoryPage> {
    return this.get(
      `/v1/chains/${network}/${chain}/address/${address}/txs?page=${page}`,
    );
  }

  async prices(): Promise<UsdPrices> {
    const raw = await this.get<{ apex: { usd: number }; eth: { usd: number } }>(
      "/v1/prices",
    );
    return { apexUsd: raw.apex.usd, ethUsd: raw.eth.usd };
  }

  /** JSON-RPC passthrough URL for EVM chains — the transport viem points at. */
  rpcUrl(network: Network, chain: ChainId): string {
    return `${this.baseUrl}/v1/chains/${network}/${chain}/rpc`;
  }

  /** Base URL for the Skyline proxy on this backend, per network. */
  bridgeUrl(network: Network): string {
    return `${this.baseUrl}/v1/bridge/${network}`;
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`);
    if (!res.ok) {
      throw new BackendApiError(res.status, await res.text());
    }
    return (await res.json()) as T;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new BackendApiError(res.status, await res.text());
    }
    return (await res.json()) as T;
  }
}

export class BackendApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`backend API error ${status}: ${body.slice(0, 200)}`);
    this.name = "BackendApiError";
  }
}
