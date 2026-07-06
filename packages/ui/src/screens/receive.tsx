import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { addressFor, type ChainId } from "@af-wallet/core";
import { Check, Copy, TriangleAlert } from "lucide-react";

import { ChainBadge } from "../ChainBadge";
import { Alert, AlertDescription } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { addressForOrNull } from "../lib/address";
import { Skeleton } from "../components/ui/skeleton";
import { useWalletCtx } from "../wallet-context";

export function Receive() {
  const { account, network } = useWalletCtx();

  if (!account) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-72 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  // Vector uses the mainnet-flag address (addr1…) on both networks, so this
  // never throws; Prime testnet is the odd one out (addr_test1…) and can be
  // null for accounts persisted before the split, until the unlock backfill.
  const cardanoMainnetAddress = addressFor(account, "vector", network);
  const primeAddress = addressForOrNull(account, "prime", network);

  return (
    <div className="space-y-4">
      {network === "testnet" ? (
        <>
          {primeAddress !== null ? (
            <AddressCard
              title="Prime address"
              chains={["prime"]}
              address={primeAddress}
              warning="Prime testnet uses testnet addresses (addr_test1…). Your Vector testnet address is different — it's on the card below."
            />
          ) : (
            <Skeleton className="h-72 w-full rounded-xl" />
          )}
          <AddressCard
            title="Vector address"
            chains={["vector"]}
            address={cardanoMainnetAddress}
          />
        </>
      ) : (
        <AddressCard
          title="Cardano address"
          chains={["prime", "vector"]}
          address={cardanoMainnetAddress}
          warning="This one address exists on both Prime and Vector. The chain the sender submits on decides where the funds land — agree on the chain before they send."
        />
      )}
      <AddressCard
        title="EVM address"
        chains={["nexus", "base"]}
        address={account.evmAddress}
      />
    </div>
  );
}

function AddressCard({
  title,
  chains,
  address,
  warning,
}: {
  title: string;
  chains: ChainId[];
  address: string;
  warning?: string;
}) {
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setQrUrl(null);
    void QRCode.toDataURL(address, { margin: 1, width: 192 }).then((url) => {
      if (!cancelled) setQrUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [address]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{title}</CardTitle>
        <div className="flex flex-wrap gap-1.5">
          {chains.map((chain) => (
            <ChainBadge key={chain} chain={chain} />
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {warning && (
          <Alert>
            <TriangleAlert className="size-4" />
            <AlertDescription className="text-xs">{warning}</AlertDescription>
          </Alert>
        )}
        <div className="flex justify-center">
          {qrUrl ? (
            <img
              src={qrUrl}
              alt={`QR code for ${title}`}
              className="size-40 rounded-md"
            />
          ) : (
            <Skeleton className="size-40 rounded-md" />
          )}
        </div>
        <p className="break-all rounded-md bg-muted p-2 font-mono text-xs">
          {address}
        </p>
        <Button
          variant="outline"
          className="w-full"
          onClick={() => {
            void navigator.clipboard.writeText(address).then(() => {
              setCopied(true);
            });
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy address"}
        </Button>
      </CardContent>
    </Card>
  );
}
