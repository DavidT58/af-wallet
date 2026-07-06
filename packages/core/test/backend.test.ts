import { afterEach, describe, expect, it, vi } from "vitest";
import { BackendApiError, BackendClient } from "../src/api/backend";

/** Capture every fetch and answer with one canned JSON response. */
function stubFetch(body: unknown, status = 200) {
  const impl = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response(JSON.stringify(body), { status });
    },
  );
  vi.stubGlobal("fetch", impl);
  return impl;
}

afterEach(() => vi.unstubAllGlobals());

const client = new BackendClient("http://backend");

describe("BackendClient", () => {
  it("health hits /healthz", async () => {
    const impl = stubFetch({ status: "ok", version: "1.2.3" });
    expect(await client.health()).toEqual({ status: "ok", version: "1.2.3" });
    expect(String(impl.mock.calls[0]![0])).toBe("http://backend/healthz");
  });

  it("tip builds the chain path", async () => {
    const impl = stubFetch({ chain: "vector", network: "testnet", height: 99 });
    const tip = await client.tip("testnet", "vector");
    expect(tip.height).toBe(99);
    expect(String(impl.mock.calls[0]![0])).toBe(
      "http://backend/v1/chains/testnet/vector/tip",
    );
  });

  it("balance parses native and asset quantities to bigint", async () => {
    stubFetch({
      native: "123456789012345678901234567890",
      assets: [{ unit: "aa.bb", quantity: "42" }],
    });
    expect(await client.balance("mainnet", "prime", "addr1qx")).toEqual({
      native: 123456789012345678901234567890n,
      assets: [{ unit: "aa.bb", quantity: 42n }],
    });
  });

  it("balance tolerates a missing assets array (EVM chains)", async () => {
    stubFetch({ native: "0" });
    expect(await client.balance("mainnet", "nexus", "0xabc")).toEqual({
      native: 0n,
      assets: [],
    });
  });

  it("utxos and params hit the documented paths", async () => {
    const impl = stubFetch([]);
    await client.utxos("testnet", "vector", "addr1qx");
    expect(String(impl.mock.calls[0]![0])).toBe(
      "http://backend/v1/chains/testnet/vector/address/addr1qx/utxos",
    );

    const impl2 = stubFetch({ evm: { chainId: 9069, gasPrice: "1000" } });
    expect(await client.params("mainnet", "nexus")).toEqual({
      evm: { chainId: 9069, gasPrice: "1000" },
    });
    expect(String(impl2.mock.calls[0]![0])).toBe(
      "http://backend/v1/chains/mainnet/nexus/params",
    );
  });

  it("submit POSTs {tx} as JSON", async () => {
    const impl = stubFetch({ txHash: "deadbeef" });
    expect(await client.submit("testnet", "vector", "84a4")).toEqual({
      txHash: "deadbeef",
    });
    const [url, init] = impl.mock.calls[0]!;
    expect(String(url)).toBe("http://backend/v1/chains/testnet/vector/submit");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({ tx: "84a4" });
  });

  it("tx and txs build the documented paths", async () => {
    const impl = stubFetch({ found: false });
    expect(await client.tx("mainnet", "base", "0xhash")).toEqual({
      found: false,
    });
    expect(String(impl.mock.calls[0]![0])).toBe(
      "http://backend/v1/chains/mainnet/base/tx/0xhash",
    );

    const impl2 = stubFetch({ items: [], page: 3 });
    expect(await client.txs("mainnet", "base", "0xabc", 3)).toEqual({
      items: [],
      page: 3,
    });
    expect(String(impl2.mock.calls[0]![0])).toBe(
      "http://backend/v1/chains/mainnet/base/address/0xabc/txs?page=3",
    );
  });

  it("prices flattens the CoinGecko shape", async () => {
    stubFetch({ apex: { usd: 0.07 }, eth: { usd: 3500 } });
    expect(await client.prices()).toEqual({ apexUsd: 0.07, ethUsd: 3500 });
  });

  it("rpcUrl and bridgeUrl are plain string builders (no fetch)", () => {
    const impl = stubFetch({});
    expect(client.rpcUrl("testnet", "nexus")).toBe(
      "http://backend/v1/chains/testnet/nexus/rpc",
    );
    expect(client.bridgeUrl("mainnet")).toBe("http://backend/v1/bridge/mainnet");
    expect(impl).not.toHaveBeenCalled();
  });

  it("non-2xx responses throw BackendApiError with status and body", async () => {
    stubFetch({ error: "history not available for this chain" }, 501);
    const err = await client.txs("mainnet", "prime", "addr1qx").catch((e) => e);
    expect(err).toBeInstanceOf(BackendApiError);
    expect(err.status).toBe(501);
    expect(err.body).toContain("history not available");
    expect(err.message).toMatch(/501/);
  });
});
