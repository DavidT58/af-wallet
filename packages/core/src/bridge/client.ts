import type {
  BridgeFeeResponse,
  BridgeTransaction,
  BridgeTxFilter,
  BridgeTxPage,
  BridgeTxSubmittedRequest,
  CreateBridgeTxRequest,
  CreateBridgeTxResponse,
} from "./types";

/**
 * Client for the Skyline bridge Web API, reached through the wallet
 * backend's `/v1/bridge/{network}` reverse proxy (one origin, one CORS
 * story; the backend holds the actual Skyline base URLs).
 *
 * Flow: getFee (quote) → createTransaction (unsigned txRaw) → wallet signs
 * & submits on the source chain → notifySubmitted → poll filter/get until
 * a terminal status.
 */
export class SkylineClient {
  constructor(private readonly baseUrl: string) {}

  getFee(req: CreateBridgeTxRequest): Promise<BridgeFeeResponse> {
    return this.post("/transaction/getCardanoTxFee", req);
  }

  createTransaction(req: CreateBridgeTxRequest): Promise<CreateBridgeTxResponse> {
    return this.post("/transaction/createCardano", req);
  }

  notifySubmitted(req: BridgeTxSubmittedRequest): Promise<BridgeTransaction> {
    return this.post("/transaction/bridgingTransactionSubmitted", req);
  }

  getTransaction(id: number): Promise<BridgeTransaction> {
    return this.get(`/bridgeTransaction/${id}`);
  }

  filterTransactions(filter: BridgeTxFilter): Promise<BridgeTxPage> {
    return this.post("/bridgeTransaction/filter", filter);
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`);
    return handle<T>(res);
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return handle<T>(res);
  }
}

export class BridgeApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`bridge API error ${status}: ${body.slice(0, 200)}`);
    this.name = "BridgeApiError";
  }
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) throw new BridgeApiError(res.status, await res.text());
  return (await res.json()) as T;
}
