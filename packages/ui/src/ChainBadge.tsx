import { chainInfo, type ChainId } from "@af-wallet/core";

import { cn } from "./lib/utils";

/**
 * Full class strings per chain (not template-built) so the Tailwind scanner
 * sees them; the underlying CSS vars are --chain-{prime,vector,nexus,base}.
 */
const chainClasses: Record<ChainId, string> = {
  prime: "border-chain-prime/40 bg-chain-prime/10 text-chain-prime",
  vector: "border-chain-vector/40 bg-chain-vector/10 text-chain-vector",
  nexus: "border-chain-nexus/40 bg-chain-nexus/10 text-chain-nexus",
  base: "border-chain-base/40 bg-chain-base/10 text-chain-base",
};

export function ChainBadge({
  chain,
  className,
}: {
  chain: ChainId;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        chainClasses[chain],
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {chainInfo(chain).name}
    </span>
  );
}
