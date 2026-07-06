import { afterEach, describe, expect, it, vi } from "vitest";
import { BackendClient, type BackendUtxo } from "../src/api/backend";
import {
  BackendProvider,
  backendUtxoToLucid,
  blockfrostToProtocolParameters,
  ogmiosToProtocolParameters,
} from "../src/providers/backend-provider";
import ogmiosParams from "./fixtures/ogmios-params.json";
import blockfrostParams from "./fixtures/blockfrost-params.json";

const POLICY = "1f7a58a1aa1e6b047a42109ade331ce26c9c2cce027d043ff264fb1f";
const NAME_HEX = "474f4c44"; // "GOLD"
const UNIT = POLICY + NAME_HEX;

const UTXOS: BackendUtxo[] = [
  {
    txHash: "aa".repeat(32),
    index: 0,
    address: "addr1qxsender",
    value: { native: "5000000", assets: [] },
  },
  {
    txHash: "bb".repeat(32),
    index: 2,
    address: "addr1qxsender",
    value: {
      native: "2000000",
      assets: [{ unit: `${POLICY}.${NAME_HEX}`, quantity: "42" }],
    },
    datumHash: "cc".repeat(32),
  },
];

/** Route fetch by URL substring; anything unmatched 404s. */
function stubFetch(routes: Record<string, unknown>) {
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    void init;
    const url = String(input);
    for (const [fragment, body] of Object.entries(routes)) {
      if (url.includes(fragment)) {
        return new Response(JSON.stringify(body), { status: 200 });
      }
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
  });
  vi.stubGlobal("fetch", impl);
  return impl;
}

afterEach(() => vi.unstubAllGlobals());

function makeProvider() {
  return new BackendProvider(
    new BackendClient("http://backend"),
    "testnet",
    "vector",
  );
}

describe("protocol parameter mapping (real Ogmios fixture)", () => {
  it("maps the verbatim Ogmios result to Lucid's ProtocolParameters", async () => {
    stubFetch({ "/v1/chains/testnet/vector/params": { cardano: ogmiosParams } });
    const pp = await makeProvider().getProtocolParameters();

    expect(pp.minFeeA).toBe(45);
    expect(pp.minFeeB).toBe(156253);
    expect(pp.maxTxSize).toBe(16384);
    expect(pp.maxValSize).toBe(5000);
    expect(pp.coinsPerUtxoByte).toBe(4310n);
    expect(pp.keyDeposit).toBe(500000000n);
    expect(pp.poolDeposit).toBe(5000000000000n);
    expect(pp.drepDeposit).toBe(1000000000000n);
    expect(pp.govActionDeposit).toBe(1000000000n);
    // scriptExecutionPrices: "577/10000", "721/10000000"
    expect(pp.priceMem).toBeCloseTo(0.0577, 10);
    expect(pp.priceStep).toBeCloseTo(0.0000721, 12);
    expect(pp.maxTxExMem).toBe(16000000n);
    expect(pp.maxTxExSteps).toBe(10000000000n);
    expect(pp.collateralPercentage).toBe(150);
    expect(pp.maxCollateralInputs).toBe(3);
    expect(pp.minFeeRefScriptCostPerByte).toBe(15);
    expect(pp.costModels.PlutusV1).toHaveLength(166);
    expect(pp.costModels.PlutusV2).toHaveLength(175);
    expect(pp.costModels.PlutusV3).toHaveLength(297);
  });

  it("defaults drep/govAction deposits to 0n when absent", () => {
    const {
      delegateRepresentativeDeposit: _d,
      governanceActionDeposit: _g,
      ...pruned
    } = ogmiosParams as Record<string, unknown>;
    const pp = ogmiosToProtocolParameters(pruned as never);
    expect(pp.drepDeposit).toBe(0n);
    expect(pp.govActionDeposit).toBe(0n);
  });
});

describe("protocol parameter mapping (real Blockfrost fixture, Prime testnet)", () => {
  it("maps the verbatim Blockfrost result to Lucid's ProtocolParameters", async () => {
    stubFetch({
      "/v1/chains/testnet/vector/params": { cardanoBf: blockfrostParams },
    });
    const pp = await makeProvider().getProtocolParameters();

    expect(pp.minFeeA).toBe(47);
    expect(pp.minFeeB).toBe(158298);
    expect(pp.maxTxSize).toBe(16384);
    expect(pp.maxValSize).toBe(5000); // "5000" string in the fixture
    expect(pp.keyDeposit).toBe(0n);
    expect(pp.poolDeposit).toBe(0n);
    expect(pp.coinsPerUtxoByte).toBe(4310n);
    expect(pp.priceMem).toBeCloseTo(5.77, 10);
    expect(pp.priceStep).toBeCloseTo(0.00721, 10);
    expect(pp.maxTxExMem).toBe(16000000n);
    expect(pp.maxTxExSteps).toBe(10000000000n);
    expect(pp.collateralPercentage).toBe(150);
    expect(pp.maxCollateralInputs).toBe(3);
    // Pre-Conway chain: no drep/govAction deposits or ref-script fee yet.
    expect(pp.drepDeposit).toBe(0n);
    expect(pp.govActionDeposit).toBe(0n);
    expect(pp.minFeeRefScriptCostPerByte).toBe(0);
  });

  it("converts index-keyed cost model objects to ordered arrays", () => {
    const pp = blockfrostToProtocolParameters(blockfrostParams as never);
    expect(pp.costModels.PlutusV1).toHaveLength(166);
    expect(pp.costModels.PlutusV1[0]).toBe(197209);
    expect(pp.costModels.PlutusV1[14]).toBe(2477736); // numeric, not lexicographic, key order
    expect(pp.costModels.PlutusV1[165]).toBe(1);
    expect(pp.costModels.PlutusV2).toHaveLength(175);
    expect(pp.costModels.PlutusV3).toEqual([]); // absent on this chain
  });

  it("prefers cardanoBf when both keys are present and errors when neither is", async () => {
    stubFetch({
      "/v1/chains/testnet/vector/params": {
        cardano: ogmiosParams,
        cardanoBf: blockfrostParams,
      },
    });
    expect((await makeProvider().getProtocolParameters()).minFeeA).toBe(47);

    stubFetch({ "/v1/chains/testnet/vector/params": {} });
    await expect(makeProvider().getProtocolParameters()).rejects.toThrow(
      /no cardano protocol parameters/,
    );
  });
});

describe("UTxO mapping", () => {
  it("maps backend utxos to Lucid UTxOs with concatenated units", () => {
    const utxo = backendUtxoToLucid(UTXOS[1]!);
    expect(utxo).toMatchObject({
      txHash: "bb".repeat(32),
      outputIndex: 2,
      address: "addr1qxsender",
      datumHash: "cc".repeat(32),
    });
    expect(utxo.assets).toEqual({ lovelace: 2000000n, [UNIT]: 42n });
  });

  it("getUtxos hits the backend and getUtxosWithUnit filters", async () => {
    stubFetch({ "/address/addr1qxsender/utxos": UTXOS });
    const provider = makeProvider();
    const all = await provider.getUtxos("addr1qxsender");
    expect(all).toHaveLength(2);
    expect(all[0]!.assets).toEqual({ lovelace: 5000000n });

    const withUnit = await provider.getUtxosWithUnit("addr1qxsender", UNIT);
    expect(withUnit).toHaveLength(1);
    expect(withUnit[0]!.txHash).toBe("bb".repeat(32));
  });

  it("rejects credential queries", async () => {
    await expect(
      makeProvider().getUtxos({ type: "Key", hash: "00" }),
    ).rejects.toThrow(/credential/);
  });
});

describe("remaining Provider methods", () => {
  it("getDelegation returns the empty delegation", async () => {
    expect(await makeProvider().getDelegation()).toEqual({
      poolId: null,
      rewards: 0n,
    });
  });

  it("getDatum / getUtxoByUnit / getUtxosByOutRef throw clearly", async () => {
    const provider = makeProvider();
    await expect(provider.getDatum()).rejects.toThrow(/datums not supported/);
    await expect(provider.getUtxoByUnit()).rejects.toThrow(/not supported/);
    await expect(provider.getUtxosByOutRef()).rejects.toThrow(/not supported/);
  });

  it("submitTx posts CBOR hex and returns the hash", async () => {
    const impl = stubFetch({ "/submit": { txHash: "deadbeef" } });
    expect(await makeProvider().submitTx("84a4...")).toBe("deadbeef");
    const init = impl.mock.calls[0]![1];
    expect(JSON.parse(init?.body as string)).toEqual({ tx: "84a4..." });
  });

  it("evaluateTx maps Ogmios budgets to EvalRedeemers", async () => {
    stubFetch({
      "/evaluate": [
        { validator: { index: 1, purpose: "spend" }, budget: { memory: 100, cpu: 200 } },
      ],
    });
    expect(await makeProvider().evaluateTx("84a4...")).toEqual([
      { ex_units: { mem: 100, steps: 200 }, redeemer_index: 1, redeemer_tag: "spend" },
    ]);
  });

  it("awaitTx resolves true once the tx is found", async () => {
    stubFetch({ "/tx/deadbeef": { found: true, height: 123 } });
    expect(await makeProvider().awaitTx("deadbeef", 1)).toBe(true);
  });

  it("awaitTx polls until found", async () => {
    const responses = [{ found: false }, { found: false }, { found: true }];
    const impl = vi.fn(async () =>
      new Response(JSON.stringify(responses.shift()), { status: 200 }),
    );
    vi.stubGlobal("fetch", impl);
    expect(await makeProvider().awaitTx("deadbeef", 1)).toBe(true);
    expect(impl).toHaveBeenCalledTimes(3);
  });

  it("awaitTx gives up (false) when the next poll would exceed the ~120s cap", async () => {
    stubFetch({ "/tx/deadbeef": { found: false } });
    // A check interval longer than the cap forces the deadline branch after one poll.
    expect(await makeProvider().awaitTx("deadbeef", 200_000)).toBe(false);
  });
});
