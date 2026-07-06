import { useEffect, useMemo, useState } from "react";
import {
  ALL_CHAIN_IDS,
  BackendApiError,
  chainInfo,
  erc20Balance,
  erc20Info,
  explorerTxUrl,
  formatAmount,
  makeEvmWallet,
  parseAmount,
  sendCardano,
  sendErc20,
  sendEvmNative,
  type AddressBookEntry,
  type Balance,
  type ChainId,
} from "@af-wallet/core";
import { BookUser, Check, Copy, ExternalLink, Loader2 } from "lucide-react";

import { ChainBadge } from "../ChainBadge";
import { Alert, AlertDescription, AlertTitle } from "../components/ui/alert";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Skeleton } from "../components/ui/skeleton";
import { addressForOrNull, cardanoAddressPrefix } from "../lib/address";
import { useWalletCtx } from "../wallet-context";

const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
/** Left un-spent on cardano-kind Max so the tx fee is always covered. */
const CARDANO_FEE_HEADROOM = 500_000n; // 0.5 APEX
/** Outputs below the chain's min-UTxO get silently bumped; refuse instead. */
const CARDANO_MIN_SEND = 1_000_000n; // 1 APEX

function errorMessage(err: unknown): string {
  if (err instanceof BackendApiError) {
    try {
      const parsed = JSON.parse(err.body) as { error?: string };
      if (parsed.error) return parsed.error;
    } catch {
      // fall through to the generic message
    }
    return `Backend error (HTTP ${err.status})`;
  }
  if (err instanceof TypeError) {
    return "Could not reach the backend — check the URL and that it is running.";
  }
  return err instanceof Error ? err.message : String(err);
}

/** Human label for a backend asset unit "policyHex.assetNameHex". */
function assetLabel(unit: string): string {
  const [policy = "", nameHex = ""] = unit.split(".");
  let name = "";
  for (let i = 0; i + 1 < nameHex.length; i += 2) {
    const code = parseInt(nameHex.slice(i, i + 2), 16);
    if (code < 0x20 || code > 0x7e) {
      name = "";
      break;
    }
    name += String.fromCharCode(code);
  }
  return name !== "" ? name : `${policy.slice(0, 8)}…${nameHex.slice(-6)}`;
}

interface TokenInfo {
  address: `0x${string}`;
  symbol: string;
  decimals: number;
  balance: bigint;
}

type Step = "form" | "review" | "sent";

export function Send() {
  const { backend, network, session, account, walletStore, refreshNonce, bumpRefresh } =
    useWalletCtx();

  const [chain, setChain] = useState<ChainId>("prime");
  // "native" | "ca:<unit>" (cardano asset) | "erc20" (custom token)
  const [assetKey, setAssetKey] = useState("native");
  const [tokenAddress, setTokenAddress] = useState("");
  const [tokenInfo, setTokenInfo] = useState<TokenInfo | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [tokenLoading, setTokenLoading] = useState(false);
  const [to, setTo] = useState("");
  const [amountText, setAmountText] = useState("");
  const [balance, setBalance] = useState<Balance | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [book, setBook] = useState<AddressBookEntry[]>([]);
  const [step, setStep] = useState<Step>("form");
  const [review, setReview] = useState<{ to: string; amount: bigint; fee: bigint | null } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [hashCopied, setHashCopied] = useState(false);

  const info = chainInfo(chain);
  const kind = info.kind;
  /** addr1 vs addr_test1 — only meaningful while kind === "cardano". */
  const cardanoPrefix = cardanoAddressPrefix(chain, network);
  /** Null while locked, or pre-backfill on Prime testnet (skeleton below). */
  const fromAddress = account === null ? null : addressForOrNull(account, chain, network);

  useEffect(() => {
    if (fromAddress === null) return;
    let cancelled = false;
    setBalance(null);
    setBalanceError(null);
    backend.balance(network, chain, fromAddress).then(
      (b) => {
        if (!cancelled) setBalance(b);
      },
      (err: unknown) => {
        if (!cancelled) setBalanceError(errorMessage(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [backend, network, chain, fromAddress, refreshNonce]);

  useEffect(() => {
    let cancelled = false;
    void walletStore.listAddresses().then((list) => {
      if (!cancelled) setBook(list);
    });
    return () => {
      cancelled = true;
    };
  }, [walletStore, refreshNonce]);

  // The header's network toggle and account switcher stay clickable during
  // review — and Prime/Vector share the addr1 prefix across networks — so a
  // reviewed tx must never be signed under a switched context. Drop back to
  // the form instead.
  useEffect(() => {
    setReview(null);
    setStep((s) => (s === "review" ? "form" : s));
  }, [network, account?.index]);

  const sel = useMemo(() => {
    if (assetKey === "erc20") {
      return {
        symbol: tokenInfo?.symbol ?? "token",
        decimals: tokenInfo?.decimals ?? 18,
        available: tokenInfo?.balance ?? null,
        unit: null as string | null,
      };
    }
    if (assetKey.startsWith("ca:")) {
      const unit = assetKey.slice(3);
      const owned = balance?.assets.find((a) => a.unit === unit);
      return {
        symbol: assetLabel(unit),
        // Cardano native assets carry no on-chain decimals; amounts are raw units.
        decimals: 0,
        available: owned?.quantity ?? null,
        unit,
      };
    }
    return {
      symbol: info.nativeSymbol,
      decimals: info.nativeDecimals,
      available: balance?.native ?? null,
      unit: null as string | null,
    };
  }, [assetKey, tokenInfo, balance, info]);

  // Cardano book entries can be either flavor; only offer the ones that
  // match the selected chain + network (addr1 vs addr_test1).
  const bookMatches = book.filter(
    (e) => e.chainKind === kind && (kind !== "cardano" || e.address.startsWith(cardanoPrefix)),
  );

  function switchChain(next: ChainId) {
    const nextKind = chainInfo(next).kind;
    setChain(next);
    setAssetKey("native");
    setTokenAddress("");
    setTokenInfo(null);
    setTokenError(null);
    setAmountText("");
    setError(null);
    const sameToShape =
      nextKind === kind &&
      (nextKind !== "cardano" || cardanoAddressPrefix(next, network) === cardanoPrefix);
    if (!sameToShape) setTo("");
  }

  function resetForm() {
    setAssetKey("native");
    setTokenAddress("");
    setTokenInfo(null);
    setTokenError(null);
    setTo("");
    setAmountText("");
    setReview(null);
    setError(null);
    setTxHash(null);
    setHashCopied(false);
    setStep("form");
  }

  async function loadToken() {
    const address = tokenAddress.trim();
    if (!EVM_ADDRESS_RE.test(address)) {
      setTokenError("Enter a valid 0x… token contract address.");
      return;
    }
    if (!session || !account) return;
    setTokenLoading(true);
    setTokenError(null);
    setTokenInfo(null);
    try {
      const { publicClient } = makeEvmWallet({
        mnemonic: session.mnemonic,
        accountIndex: account.index,
        network,
        chain,
        backend,
      });
      const token = address as `0x${string}`;
      const [meta, owned] = await Promise.all([
        erc20Info(publicClient, token),
        erc20Balance(publicClient, token, account.evmAddress),
      ]);
      setTokenInfo({ address: token, symbol: meta.symbol, decimals: meta.decimals, balance: owned });
    } catch (err) {
      setTokenError(errorMessage(err));
    } finally {
      setTokenLoading(false);
    }
  }

  /** Native-transfer fee estimate: 21000 gas at the backend's gas price. */
  async function fetchEvmFee(): Promise<bigint | null> {
    try {
      const params = await backend.params(network, chain);
      return params.evm ? 21_000n * BigInt(params.evm.gasPrice) : null;
    } catch {
      return null;
    }
  }

  async function fillMax() {
    if (sel.available === null) return;
    let max = sel.available;
    if (assetKey === "native") {
      if (kind === "cardano") {
        max -= CARDANO_FEE_HEADROOM;
      } else {
        const fee = await fetchEvmFee();
        if (fee === null) {
          setError("Could not fetch the gas price to compute Max.");
          return;
        }
        // Nodes require balance >= value + gasLimit * maxFeePerGas, and on
        // EIP-1559 chains viem caps the fee at ~1.2*baseFee + tip — above
        // the eth_gasPrice spot estimate. Reserve double the estimate so
        // Max is never rejected; the unspent remainder is dust.
        max -= fee * 2n;
      }
    }
    setError(null);
    setAmountText(formatAmount(max > 0n ? max : 0n, sel.decimals));
  }

  async function goReview() {
    setError(null);
    const toTrimmed = to.trim();
    if (kind === "cardano" && !toTrimmed.startsWith(cardanoPrefix)) {
      const otherPrefix = cardanoPrefix === "addr1" ? "addr_test1" : "addr1";
      setError(
        toTrimmed.startsWith(otherPrefix)
          ? `${info.name} ${network} uses ${cardanoPrefix}… addresses — that recipient is an ${otherPrefix}… address.`
          : `Recipient must be an ${cardanoPrefix}… address.`,
      );
      return;
    }
    if (kind === "evm" && !EVM_ADDRESS_RE.test(toTrimmed)) {
      setError("Recipient must be a 0x… address (40 hex characters).");
      return;
    }
    if (toTrimmed === fromAddress) {
      setError("Recipient is your own address.");
      return;
    }
    let amount: bigint;
    try {
      amount = parseAmount(amountText, sel.decimals);
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    if (amount <= 0n) {
      setError("Amount must be greater than zero.");
      return;
    }
    if (kind === "cardano" && assetKey === "native" && amount < CARDANO_MIN_SEND) {
      setError("Minimum send is 1 APEX — smaller outputs are rejected by the chain.");
      return;
    }
    if (sel.available !== null && amount > sel.available) {
      setError(
        `Amount exceeds your balance of ${formatAmount(sel.available, sel.decimals)} ${sel.symbol}.`,
      );
      return;
    }
    setReviewing(true);
    const fee = kind === "evm" && assetKey === "native" ? await fetchEvmFee() : null;
    setReviewing(false);
    setReview({ to: toTrimmed, amount, fee });
    setStep("review");
  }

  async function confirmSend() {
    if (!session || !account || !review || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const base = {
        mnemonic: session.mnemonic,
        accountIndex: account.index,
        network,
        chain,
        backend,
      };
      let hash: string;
      if (kind === "cardano") {
        if (sel.unit !== null) {
          // Lucid attaches the required min-APEX to the output when lovelace
          // is 0; the Lucid unit is policy+name hex without the dot.
          hash = (
            await sendCardano({
              ...base,
              to: review.to,
              lovelace: 0n,
              assets: { [sel.unit.replace(".", "")]: review.amount },
            })
          ).txHash;
        } else {
          hash = (await sendCardano({ ...base, to: review.to, lovelace: review.amount })).txHash;
        }
      } else if (assetKey === "erc20") {
        if (!tokenInfo) throw new Error("Token not loaded.");
        hash = (
          await sendErc20({ ...base, token: tokenInfo.address, to: review.to, amount: review.amount })
        ).txHash;
      } else {
        hash = (await sendEvmNative({ ...base, to: review.to, wei: review.amount })).txHash;
      }
      setTxHash(hash);
      setStep("sent");
      bumpRefresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  // fromAddress is also null for accounts persisted before the Prime-testnet
  // address split, until the unlock backfill re-derives them.
  if (!account || !session || fromAddress === null) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (step === "sent" && txHash !== null) {
    const explorer = explorerTxUrl(chain, network, txHash);
    return (
      <Card>
        <CardHeader>
          <CardTitle>Transaction submitted</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <ChainBadge chain={chain} />
          <div className="flex items-start gap-1 rounded-md border p-2">
            <span className="min-w-0 flex-1 break-all font-mono text-xs">{txHash}</span>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0"
              aria-label="Copy transaction hash"
              onClick={() => {
                void navigator.clipboard.writeText(txHash).then(() => setHashCopied(true));
              }}
            >
              {hashCopied ? <Check /> : <Copy />}
            </Button>
          </div>
          {explorer && (
            <a
              href={explorer}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
            >
              View in explorer <ExternalLink className="size-3.5" />
            </a>
          )}
          <Button className="w-full" onClick={resetForm}>
            Send another
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (step === "review" && review !== null) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Review</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between">
            <ChainBadge chain={chain} />
            <Badge variant="outline" className="capitalize">
              {network}
            </Badge>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">From</p>
            <p className="break-all font-mono text-xs">{fromAddress}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">To</p>
            <p className="break-all font-mono text-xs">{review.to}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Amount</p>
            <p className="text-lg font-semibold">
              {formatAmount(review.amount, sel.decimals)}{" "}
              <span className="text-sm font-normal text-muted-foreground">{sel.symbol}</span>
            </p>
          </div>
          {review.fee !== null && (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Estimated network fee</p>
              <p className="text-sm">
                {formatAmount(review.fee, info.nativeDecimals)} {info.nativeSymbol}
              </p>
            </div>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertTitle>Send failed</AlertTitle>
              <AlertDescription className="break-words">{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="flex-1"
              disabled={submitting}
              onClick={() => {
                setError(null);
                setStep("form");
              }}
            >
              Back
            </Button>
            <Button className="flex-1" disabled={submitting} onClick={() => void confirmSend()}>
              {submitting && <Loader2 className="animate-spin" />}
              Confirm &amp; send
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Send</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="send-chain">Chain</Label>
          <Select value={chain} onValueChange={(v) => switchChain(v as ChainId)}>
            <SelectTrigger id="send-chain">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ALL_CHAIN_IDS.map((c) => (
                <SelectItem key={c} value={c}>
                  {chainInfo(c).name} · {chainInfo(c).nativeSymbol}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2">
            <ChainBadge chain={chain} />
            <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
              {fromAddress}
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="send-asset">Asset</Label>
          <Select
            value={assetKey}
            onValueChange={(v) => {
              setAssetKey(v);
              setAmountText("");
              setError(null);
            }}
          >
            <SelectTrigger id="send-asset">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="native">{info.nativeSymbol} (native)</SelectItem>
              {kind === "cardano" &&
                (balance?.assets ?? []).map((a) => (
                  <SelectItem key={a.unit} value={`ca:${a.unit}`}>
                    {assetLabel(a.unit)}
                  </SelectItem>
                ))}
              {kind === "evm" && <SelectItem value="erc20">Custom ERC-20 token…</SelectItem>}
            </SelectContent>
          </Select>
        </div>

        {assetKey === "erc20" && (
          <div className="space-y-1.5">
            <Label htmlFor="send-token">Token contract</Label>
            <div className="flex gap-2">
              <Input
                id="send-token"
                className="font-mono"
                value={tokenAddress}
                onChange={(e) => {
                  setTokenAddress(e.target.value);
                  setTokenInfo(null);
                  setTokenError(null);
                }}
                placeholder="0x…"
              />
              <Button
                type="button"
                variant="secondary"
                disabled={tokenLoading}
                onClick={() => void loadToken()}
              >
                {tokenLoading ? <Loader2 className="animate-spin" /> : "Load"}
              </Button>
            </div>
            {tokenError && <p className="text-xs text-destructive">{tokenError}</p>}
            {tokenInfo && (
              <p className="text-xs text-muted-foreground">
                {tokenInfo.symbol} · {tokenInfo.decimals} decimals · balance{" "}
                {formatAmount(tokenInfo.balance, tokenInfo.decimals)}
              </p>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="send-to">To</Label>
          <div className="flex gap-2">
            <Input
              id="send-to"
              className="font-mono"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder={kind === "cardano" ? `${cardanoPrefix}…` : "0x…"}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Pick from address book"
                  disabled={bookMatches.length === 0}
                >
                  <BookUser />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {bookMatches.map((entry) => (
                  <DropdownMenuItem key={entry.id} onSelect={() => setTo(entry.address)}>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{entry.label}</span>
                      <span className="max-w-52 truncate font-mono text-xs text-muted-foreground">
                        {entry.address}
                      </span>
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <Label htmlFor="send-amount">Amount</Label>
            {balance === null && balanceError === null ? (
              <Skeleton className="h-3 w-24" />
            ) : sel.available !== null ? (
              <span className="text-xs text-muted-foreground">
                Available: {formatAmount(sel.available, sel.decimals)} {sel.symbol}
              </span>
            ) : null}
          </div>
          <div className="flex gap-2">
            <Input
              id="send-amount"
              inputMode="decimal"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              placeholder="0.0"
            />
            <Button
              type="button"
              variant="secondary"
              disabled={sel.available === null}
              onClick={() => void fillMax()}
            >
              Max
            </Button>
          </div>
          {balanceError && <p className="text-xs text-destructive">{balanceError}</p>}
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}

        <Button
          className="w-full"
          disabled={
            reviewing ||
            to.trim() === "" ||
            amountText.trim() === "" ||
            (assetKey === "erc20" && tokenInfo === null)
          }
          onClick={() => void goReview()}
        >
          {reviewing && <Loader2 className="animate-spin" />}
          Review
        </Button>
      </CardContent>
    </Card>
  );
}
