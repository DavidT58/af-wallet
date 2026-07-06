import type { ReactNode } from "react";

/** Full-height dark shell; every wallet surface renders inside it. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background font-sans text-foreground">
      {children}
    </div>
  );
}
