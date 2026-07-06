import type { ChainId } from "@af-wallet/core";
import { ArrowLeftRight } from "lucide-react";

import { ChainBadge } from "../ChainBadge";
import { Badge } from "../components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";

/** Transfer routes the Skyline bridge will serve once Phase 2 lands. */
const ROUTES: Array<[ChainId, ChainId]> = [
  ["prime", "vector"],
  ["vector", "nexus"],
  ["nexus", "base"],
];

export function Bridge() {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Bridge</CardTitle>
          <Badge variant="secondary">Phase 2</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Native bridging via the Skyline bridge is coming in Phase 2. You will
          be able to move APEX between chains directly from this wallet on
          these routes:
        </p>
        <ul className="space-y-2">
          {ROUTES.map(([from, to]) => (
            <li
              key={`${from}-${to}`}
              className="flex items-center gap-2 rounded-md border p-2"
            >
              <ChainBadge chain={from} />
              <ArrowLeftRight className="size-3.5 shrink-0 text-muted-foreground" />
              <ChainBadge chain={to} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
