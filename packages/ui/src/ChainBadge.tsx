import { chainInfo, type ChainId } from "@af-wallet/core";
import { chainColors } from "./theme";

export function ChainBadge({ chain }: { chain: ChainId }) {
  const info = chainInfo(chain);
  const color = chainColors[chain];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "2px 10px",
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
        color,
        background: `${color}1a`,
        border: `1px solid ${color}55`,
      }}
    >
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: "50%",
          background: color,
        }}
      />
      {info.name}
    </span>
  );
}
