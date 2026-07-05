import type { ReactNode } from "react";
import { colors } from "./theme";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        minHeight: "100%",
        background: colors.bg,
        color: colors.text,
        fontFamily:
          "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "14px 20px",
          borderBottom: `1px solid ${colors.border}`,
        }}
      >
        <span style={{ fontSize: 18 }}>⬡</span>
        <strong style={{ fontSize: 15, letterSpacing: 0.2 }}>
          Apex Fusion Wallet
        </strong>
        <span style={{ marginLeft: "auto", fontSize: 11, color: colors.textMuted }}>
          alpha
        </span>
      </header>
      <main style={{ padding: 20 }}>{children}</main>
    </div>
  );
}
