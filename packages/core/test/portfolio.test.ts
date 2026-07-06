import { afterEach, describe, expect, it, vi } from "vitest";
import { BackendClient } from "../src/api/backend";
import {
  fetchPortfolio,
  fetchPrices,
  portfolioUsd,
  type PortfolioEntry,
} from "../src/portfolio/portfolio";
import type { Account } from "../src/session/wallet-store";

const ACCOUNT: Account = {
  index: 0,
  name: "Account 1",
  cardanoAddress: "addr1qxexample",
  rewardAddress: null,
  cardanoTestnetAddress: "addr_test1qxexample",
  testnetRewardAddress: null,
  evmAddress: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
};

afterEach(() => vi.unstubAllGlobals());

describe("fetchPortfolio", () => {
  it("collects per-chain balances and degrades failures to error entries", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        // Cardano chains must use the shared cardano address, EVM the EVM one.
        if (url.includes("/prime/")) {
          expect(url).toContain(ACCOUNT.cardanoAddress);
          return new Response(JSON.stringify({ error: "upstream not configured" }), {
            status: 503,
          });
        }
        if (url.includes("/vector/")) {
          expect(url).toContain(ACCOUNT.cardanoAddress);
          return new Response(
            JSON.stringify({
              native: "2000000",
              assets: [{ unit: "aa.bb", quantity: "7" }],
            }),
          );
        }
        expect(url).toContain(ACCOUNT.evmAddress);
        const native = url.includes("/nexus/")
          ? "1000000000000000000"
          : "500000000000000000";
        return new Response(JSON.stringify({ native, assets: [] }));
      }),
    );

    const backend = new BackendClient("http://backend");
    const entries = await fetchPortfolio(backend, "mainnet", ACCOUNT);

    expect(entries.map((e) => e.chain)).toEqual([
      "prime",
      "vector",
      "nexus",
      "base",
    ]);
    expect(entries[0]).toMatchObject({ chain: "prime", native: null });
    expect(entries[0]!.error).toMatch(/503/);
    expect(entries[1]).toMatchObject({ chain: "vector", native: 2000000n });
    expect(entries[1]!.assets).toEqual([{ unit: "aa.bb", quantity: 7n }]);
    expect(entries[2]).toMatchObject({ chain: "nexus", native: 10n ** 18n });
    expect(entries[3]).toMatchObject({ chain: "base", native: 5n * 10n ** 17n });
  });

  it("on testnet, prime queries the addr_test1 address and vector the addr1 one", async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        seen.push(String(input));
        return new Response(JSON.stringify({ native: "0", assets: [] }));
      }),
    );

    await fetchPortfolio(new BackendClient("http://backend"), "testnet", ACCOUNT);

    expect(seen.find((u) => u.includes("/prime/"))).toContain(
      ACCOUNT.cardanoTestnetAddress,
    );
    expect(seen.find((u) => u.includes("/vector/"))).toContain(
      `/${ACCOUNT.cardanoAddress}/`,
    );
  });

  it("degrades a legacy account without a testnet address to an error entry on prime", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ native: "0", assets: [] })),
      ),
    );
    const legacy = { ...ACCOUNT, cardanoTestnetAddress: undefined };

    const entries = await fetchPortfolio(
      new BackendClient("http://backend"),
      "testnet",
      legacy as unknown as Account,
    );
    expect(entries[0]).toMatchObject({ chain: "prime", native: null });
    expect(entries[0]!.error).toMatch(/no testnet address/);
    expect(entries[1]).toMatchObject({ chain: "vector", native: 0n });
  });
});

describe("prices and USD totals", () => {
  it("fetchPrices flattens the backend shape", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ apex: { usd: 0.1 }, eth: { usd: 2000 } })),
      ),
    );
    expect(await fetchPrices(new BackendClient("http://backend"))).toEqual({
      apexUsd: 0.1,
      ethUsd: 2000,
    });
  });

  it("portfolioUsd uses 6dp APEX on cardano chains, 18dp on nexus, ETH on base", () => {
    const entries: PortfolioEntry[] = [
      { chain: "prime", native: null, assets: [], error: "down" },
      { chain: "vector", native: 2_000_000n, assets: [] }, // 2 APEX
      { chain: "nexus", native: 10n ** 18n, assets: [] }, // 1 APEX
      { chain: "base", native: 5n * 10n ** 17n, assets: [] }, // 0.5 ETH
    ];
    const total = portfolioUsd(entries, { apexUsd: 0.1, ethUsd: 2000 });
    expect(total).toBeCloseTo(0.2 + 0.1 + 1000, 10);
  });
});
