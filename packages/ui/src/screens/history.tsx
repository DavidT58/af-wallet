import { useEffect, useRef, useState } from "react";
import {
  ALL_CHAIN_IDS,
  BackendApiError,
  chainInfo,
  explorerTxUrl,
  formatAmount,
  type Account,
  type ChainId,
  type TxSummary,
} from "@af-wallet/core";
import { ArrowDownLeft, ArrowUpRight, ExternalLink, Repeat } from "lucide-react";

import { ChainBadge } from "../ChainBadge";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Skeleton } from "../components/ui/skeleton";
import { useWalletCtx } from "../wallet-context";

function ownAddress(account: Account, chain: ChainId): string {
  return chainInfo(chain).kind === "cardano"
    ? account.cardanoAddress
    : account.evmAddress;
}

/**
 * Net native movement for our address: outputs to us minus inputs from us
 * (so a plain send comes out negative, amount + fee). EVM explorers return
 * checksummed or lowercase addresses, hence the case-insensitive compare.
 */
function txNet(tx: TxSummary, own: string): bigint {
  const target = own.toLowerCase();
  let net = 0n;
  for (const out of tx.outputs) {
    if (out.address.toLowerCase() === target) net += BigInt(out.native);
  }
  for (const inp of tx.inputs) {
    if (inp.address.toLowerCase() === target) net -= BigInt(inp.native);
  }
  return net;
}

function relativeTime(tsSec: number): string {
  const diff = Math.floor(Date.now() / 1000) - tsSec;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 30 * 86_400) return `${Math.floor(diff / 86_400)}d ago`;
  return new Date(tsSec * 1000).toLocaleDateString();
}

type LoadState = "loading" | "ready" | "unavailable" | "error";

export function History() {
  const { backend, network, account, refreshNonce } = useWalletCtx();
  const [chain, setChain] = useState<ChainId>("prime");
  const [txs, setTxs] = useState<TxSummary[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [errorText, setErrorText] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  // Bumped on every reset so an in-flight "Load more" from a previous
  // chain/network can't append into the fresh list.
  const generation = useRef(0);

  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    generation.current += 1;
    setState("loading");
    setTxs([]);
    setPage(1);
    backend
      .txs(network, chain, ownAddress(account, chain))
      .then((res) => {
        if (cancelled) return;
        setTxs(res.items);
        setHasMore(res.items.length > 0);
        setState("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof BackendApiError && err.status === 501) {
          setState("unavailable");
        } else {
          setErrorText(
            err instanceof BackendApiError && err.status === 503
              ? `${chainInfo(chain).name} endpoints aren't configured on the backend yet.`
              : "Couldn't load history — check your backend connection.",
          );
          setState("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [backend, network, account, chain, refreshNonce]);

  const loadMore = async () => {
    if (!account) return;
    const gen = generation.current;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const res = await backend.txs(
        network,
        chain,
        ownAddress(account, chain),
        next,
      );
      if (generation.current !== gen) return;
      setTxs((prev) => [...prev, ...res.items]);
      setPage(next);
      if (res.items.length === 0) setHasMore(false);
    } catch {
      // Leave the button in place so the user can retry.
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="space-y-4">
      <Select value={chain} onValueChange={(v) => setChain(v as ChainId)}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ALL_CHAIN_IDS.map((id) => (
            <SelectItem key={id} value={id}>
              {chainInfo(id).name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {account && (
        <div className="flex items-center gap-2">
          <ChainBadge chain={chain} />
          <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
            {ownAddress(account, chain)}
          </span>
        </div>
      )}

      {state === "loading" && (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      )}

      {state === "unavailable" && (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            History isn't available for this chain yet.
          </CardContent>
        </Card>
      )}

      {state === "error" && (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            {errorText}
          </CardContent>
        </Card>
      )}

      {state === "ready" && txs.length === 0 && (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            No transactions yet on {chainInfo(chain).name}.
          </CardContent>
        </Card>
      )}

      {state === "ready" && txs.length > 0 && account && (
        <>
          <Card>
            <CardContent className="divide-y p-0">
              {txs.map((tx, i) => (
                <TxRow
                  key={`${tx.hash}-${i}`}
                  tx={tx}
                  own={ownAddress(account, chain)}
                  chain={chain}
                  networkExplorerUrl={explorerTxUrl(chain, network, tx.hash)}
                />
              ))}
            </CardContent>
          </Card>
          {hasMore && (
            <Button
              variant="outline"
              className="w-full"
              disabled={loadingMore}
              onClick={() => void loadMore()}
            >
              {loadingMore ? "Loading…" : "Load more"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function TxRow({
  tx,
  own,
  chain,
  networkExplorerUrl,
}: {
  tx: TxSummary;
  own: string;
  chain: ChainId;
  networkExplorerUrl: string | undefined;
}) {
  const info = chainInfo(chain);
  const net = txNet(tx, own);
  const direction = net > 0n ? "Received" : net < 0n ? "Sent" : "Self";
  const Icon =
    direction === "Received"
      ? ArrowDownLeft
      : direction === "Sent"
        ? ArrowUpRight
        : Repeat;
  const amount =
    net === 0n
      ? `0 ${info.nativeSymbol}`
      : `${net > 0n ? "+" : "−"}${formatAmount(net < 0n ? -net : net, info.nativeDecimals)} ${info.nativeSymbol}`;
  const shortHash =
    tx.hash.length > 16 ? `${tx.hash.slice(0, 8)}…${tx.hash.slice(-6)}` : tx.hash;

  return (
    <div className="space-y-1 p-3">
      <div className="flex items-center gap-2">
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="text-sm font-medium">{direction}</span>
        <span className="ml-auto text-sm font-medium tabular-nums">
          {amount}
        </span>
      </div>
      <div className="flex items-center gap-2 pl-6 text-xs text-muted-foreground">
        {tx.timestamp !== undefined ? (
          <span title={new Date(tx.timestamp * 1000).toLocaleString()}>
            {relativeTime(tx.timestamp)}
          </span>
        ) : (
          <span>pending</span>
        )}
        {tx.fee !== undefined && (
          <span className="tabular-nums">
            fee {formatAmount(BigInt(tx.fee), info.nativeDecimals)}{" "}
            {info.nativeSymbol}
          </span>
        )}
        {networkExplorerUrl ? (
          <a
            href={networkExplorerUrl}
            target="_blank"
            rel="noreferrer"
            className="ml-auto inline-flex min-w-0 items-center gap-1 font-mono hover:text-foreground"
          >
            <span className="truncate">{shortHash}</span>
            <ExternalLink className="size-3 shrink-0" />
          </a>
        ) : (
          <span className="ml-auto truncate font-mono">{shortHash}</span>
        )}
      </div>
    </div>
  );
}
