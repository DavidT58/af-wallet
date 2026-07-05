import type { ChainId } from "../chains/types";

/**
 * Types mirroring the Skyline bridge Web API
 * (https://ethernal-6.gitbook.io/skyline, Web API section).
 */

/** Chain identifiers as the Skyline API names them. */
export type BridgeChain = ChainId | "cardano";

/** Lifecycle of a bridging request, in rough progression order. */
export const BRIDGE_STATUSES = [
  "Pending",
  "DiscoveredOnSource",
  "InvalidRequest",
  "SubmittedToBridge",
  "IncludedInBatch",
  "SubmittedToDestination",
  "FailedToExecuteOnDestination",
  "ExecutedOnDestination",
] as const;

export type BridgeStatus = (typeof BRIDGE_STATUSES)[number];

export function isTerminalStatus(status: BridgeStatus): boolean {
  return (
    status === "ExecutedOnDestination" ||
    status === "FailedToExecuteOnDestination" ||
    status === "InvalidRequest"
  );
}

export function isFailureStatus(status: BridgeStatus): boolean {
  return status === "FailedToExecuteOnDestination" || status === "InvalidRequest";
}

export interface CreateBridgeTxRequest {
  senderAddress: string;
  originChain: BridgeChain;
  destinationChain: BridgeChain;
  destinationAddress: string;
  /** Amount as a string in the source chain's smallest unit. */
  amount: string;
  isNativeToken: boolean;
  bridgingFee?: string;
  operationFee?: string;
  utxoCacheKey?: string;
}

export interface CreateBridgeTxResponse {
  /** Unsigned transaction (hex CBOR) — sign locally, never send keys anywhere. */
  txRaw: string;
  txHash: string;
  bridgingFee: string;
  amount: string;
  nativeTokenAmount: string;
  isFallback: boolean;
}

export interface BridgeFeeResponse {
  /** Source-chain transaction fee. */
  fee: string;
  /** Fee covering submission on the destination chain. */
  bridgingFee: string;
}

export interface BridgeTxSubmittedRequest {
  originChain: BridgeChain;
  destinationChain: BridgeChain;
  originTxHash: string;
  senderAddress: string;
  receiverAddrs: string[];
  amount: string;
  nativeTokenAmount: string;
  txRaw: string;
  isFallback: boolean;
}

export interface BridgeTransaction {
  id: number;
  senderAddress: string;
  receiverAddresses: string;
  amount: string;
  nativeTokenAmount: string;
  originChain: BridgeChain;
  destinationChain: BridgeChain;
  sourceTxHash: string;
  destinationTxHash: string | null;
  status: BridgeStatus;
  createdAt: string;
  finishedAt: string | null;
}

export interface BridgeTxFilter {
  senderAddress: string;
  originChain: BridgeChain;
  destinationChain?: BridgeChain;
  receiverAddress?: string;
  page?: number;
  perPage?: number;
  orderBy?: string;
  order?: "asc" | "desc";
}

export interface BridgeTxPage {
  items: BridgeTransaction[];
  page: number;
  perPage: number;
  total: number;
}
