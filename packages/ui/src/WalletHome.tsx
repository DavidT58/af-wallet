import { useEffect, useState } from "react";
import { ALL_CHAIN_IDS, BackendClient } from "@af-wallet/core";
import { AppShell } from "./AppShell";
import { ChainBadge } from "./ChainBadge";
import { colors } from "./theme";

/**
 * Placeholder home screen shared by the extension popup and the web app
 * during phase 0: shows the supported chains and backend connectivity.
 * Replaced by the real unified dashboard in phase 1.
 */
export function WalletHome({ backendUrl }: { backendUrl: string }) {
  const [health, setHealth] = useState<"checking" | "ok" | "down">("checking");

  useEffect(() => {
    let cancelled = false;
    setHealth("checking");
    new BackendClient(backendUrl)
      .health()
      .then(() => !cancelled && setHealth("ok"))
      .catch(() => !cancelled && setHealth("down"));
    return () => {
      cancelled = true;
    };
  }, [backendUrl]);

  return (
    <AppShell>
      <p style={{ margin: "0 0 6px", fontSize: 13, color: colors.textMuted }}>
        One wallet for the whole ecosystem
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 20 }}>
        {ALL_CHAIN_IDS.map((c) => (
          <ChainBadge key={c} chain={c} />
        ))}
      </div>
      <div
        style={{
          padding: "10px 14px",
          borderRadius: 8,
          border: `1px solid ${colors.border}`,
          background: colors.surface,
          fontSize: 13,
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background:
              health === "ok"
                ? colors.success
                : health === "down"
                  ? colors.danger
                  : colors.textMuted,
          }}
        />
        {health === "checking" && "Checking backend…"}
        {health === "ok" && "Backend connected"}
        {health === "down" && `Backend unreachable (${backendUrl})`}
      </div>
    </AppShell>
  );
}
