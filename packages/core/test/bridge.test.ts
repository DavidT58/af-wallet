import { describe, expect, it } from "vitest";
import {
  BRIDGE_STATUSES,
  isFailureStatus,
  isTerminalStatus,
} from "../src/bridge/types";

describe("bridge status semantics", () => {
  it("classifies exactly three statuses as terminal", () => {
    const terminal = BRIDGE_STATUSES.filter(isTerminalStatus);
    expect(terminal).toEqual([
      "InvalidRequest",
      "FailedToExecuteOnDestination",
      "ExecutedOnDestination",
    ]);
  });

  it("classifies failures", () => {
    expect(isFailureStatus("FailedToExecuteOnDestination")).toBe(true);
    expect(isFailureStatus("InvalidRequest")).toBe(true);
    expect(isFailureStatus("ExecutedOnDestination")).toBe(false);
    expect(isFailureStatus("Pending")).toBe(false);
  });
});
