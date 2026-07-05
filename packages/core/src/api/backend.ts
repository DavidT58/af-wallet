import type { ChainId, Network } from "../chains/types";

/**
 * Client for the wallet's own Go backend — the single data plane the app
 * talks to. The base URL is user-configurable (self-hosting supported).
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

export class BackendClient {
  constructor(readonly baseUrl: string) {}

  async health(): Promise<BackendHealth> {
    return this.get("/healthz");
  }

  async tip(network: Network, chain: ChainId): Promise<ChainTip> {
    return this.get(`/v1/chains/${network}/${chain}/tip`);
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
