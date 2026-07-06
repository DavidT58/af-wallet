import { useEffect, useState } from "react";
import {
  chainInfo,
  fetchPortfolio,
  fetchPrices,
  formatAmount,
  formatUsd,
  portfolioUsd,
  type PortfolioEntry,
  type UsdPrices,
} from "@af-wallet/core";
import { RefreshCw } from "lucide-react";

import { ChainBadge } from "../ChainBadge";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import { Skeleton } from "../components/ui/skeleton";
import { useWalletCtx } from "../wallet-context";

/** BackendApiError messages start with "backend API error <status>: ...". */
function isNotConfigured(message: string): boolean {
  return /^backend API error 50[13]\b/.test(message);
}

function usd(value: number): string {
  return value.toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
  });
}

export function Dashboard() {
  const { backend, network, account, refreshNonce, bumpRefresh } =
    useWalletCtx();
  const [entries, setEntries] = useState<PortfolioEntry[] | null>(null);
  const [prices, setPrices] = useState<UsdPrices | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    setLoading(true);
    void (async () => {
      // fetchPortfolio never rejects (per-chain errors become entries);
      // prices can fail independently without sinking the balances.
      const [portfolio, priceResult] = await Promise.all([
        fetchPortfolio(backend, network, account),
        fetchPrices(backend).catch(() => null),
      ]);
      if (cancelled) return;
      setEntries(portfolio);
      setPrices(priceResult);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [backend, network, account, refreshNonce]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Portfolio</h2>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          aria-label="Refresh balances"
          disabled={loading}
          onClick={bumpRefresh}
        >
          <RefreshCw className={loading ? "animate-spin" : undefined} />
        </Button>
      </div>

      {entries === null ? (
        <div className="space-y-4">
          <Skeleton className="h-20 w-full rounded-xl" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <>
          <Card>
            <CardContent className="space-y-1 p-4">
              <p className="text-xs text-muted-foreground">Total balance</p>
              {prices ? (
                <p className="text-2xl font-semibold tabular-nums">
                  {usd(portfolioUsd(entries, prices))}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  USD prices unavailable right now.
                </p>
              )}
            </CardContent>
          </Card>

          <div className="space-y-3">
            {entries.map((entry) => (
              <ChainRow key={entry.chain} entry={entry} prices={prices} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ChainRow({
  entry,
  prices,
}: {
  entry: PortfolioEntry;
  prices: UsdPrices | null;
}) {
  const info = chainInfo(entry.chain);
  const tokenCount =
    info.kind === "cardano"
      ? entry.assets.length === 0
        ? "No tokens"
        : `${entry.assets.length} token${entry.assets.length === 1 ? "" : "s"}`
      : null;

  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 flex-col items-start gap-1.5">
          <ChainBadge chain={entry.chain} />
          {entry.native !== null && tokenCount && (
            <span className="text-xs text-muted-foreground">{tokenCount}</span>
          )}
        </div>
        {entry.native === null ? (
          <p className="max-w-48 text-right text-xs text-muted-foreground">
            {isNotConfigured(entry.error ?? "")
              ? `${info.name} endpoints not configured yet`
              : "Couldn't load balance — check your backend connection"}
          </p>
        ) : (
          <div className="text-right">
            <p className="text-sm font-medium tabular-nums">
              {formatAmount(entry.native, info.nativeDecimals)}{" "}
              {info.nativeSymbol}
            </p>
            {prices && (
              <p className="text-xs text-muted-foreground tabular-nums">
                {usd(
                  formatUsd(
                    entry.native,
                    info.nativeDecimals,
                    info.nativeSymbol === "ETH" ? prices.ethUsd : prices.apexUsd,
                  ),
                )}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
