import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  isAddress,
  type Account,
  type Address,
  type Chain,
  type PublicClient,
  type Transport,
  type WalletClient,
} from "viem";
import type { BackendClient } from "../../api/backend";
import { deriveEvmAccount } from "../../keys/evm";
import { chainInfo } from "../registry";
import type { ChainId, Network } from "../types";

/** Minimal ERC-20 ABI: everything the wallet needs, nothing more. */
export const ERC20_ABI = [
  {
    type: "function",
    name: "transfer",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
  },
] as const;

/** viem Chain definition pointing at the backend's JSON-RPC passthrough. */
export function evmChain(chain: ChainId, network: Network, rpcUrl: string): Chain {
  const info = chainInfo(chain);
  const id = info.evmChainId?.[network];
  if (info.kind !== "evm" || id === undefined) {
    throw new Error(`${chain} is not an EVM chain on ${network}`);
  }
  return defineChain({
    id,
    name: info.name,
    nativeCurrency: {
      name: info.nativeSymbol,
      symbol: info.nativeSymbol,
      decimals: info.nativeDecimals,
    },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
}

export interface EvmWalletParams {
  mnemonic: string;
  accountIndex: number;
  network: Network;
  chain: ChainId;
  backend: BackendClient;
}

export interface EvmWallet {
  publicClient: PublicClient;
  walletClient: WalletClient<Transport, Chain, Account>;
  address: Address;
}

export function makeEvmWallet(params: EvmWalletParams): EvmWallet {
  const { mnemonic, accountIndex, network, chain, backend } = params;
  const chainDef = evmChain(chain, network, backend.rpcUrl(network, chain));
  const transport = http(chainDef.rpcUrls.default.http[0]);
  const account = deriveEvmAccount(mnemonic, accountIndex);
  return {
    publicClient: createPublicClient({ chain: chainDef, transport }),
    walletClient: createWalletClient({ account, chain: chainDef, transport }),
    address: account.address,
  };
}

export async function sendEvmNative(
  params: EvmWalletParams & { to: string; wei: bigint },
): Promise<{ txHash: `0x${string}` }> {
  const to = checkedAddress(params.to);
  const { walletClient } = makeEvmWallet(params);
  const txHash = await walletClient.sendTransaction({ to, value: params.wei });
  return { txHash };
}

export async function sendErc20(
  params: EvmWalletParams & { token: string; to: string; amount: bigint },
): Promise<{ txHash: `0x${string}` }> {
  const token = checkedAddress(params.token);
  const to = checkedAddress(params.to);
  const { publicClient, walletClient } = makeEvmWallet(params);
  const { request } = await publicClient.simulateContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "transfer",
    args: [to, params.amount],
    account: walletClient.account,
  });
  const txHash = await walletClient.writeContract(request);
  return { txHash };
}

export async function erc20Info(
  publicClient: PublicClient,
  token: Address,
): Promise<{ symbol: string; decimals: number }> {
  const [symbol, decimals] = await Promise.all([
    publicClient.readContract({ address: token, abi: ERC20_ABI, functionName: "symbol" }),
    publicClient.readContract({ address: token, abi: ERC20_ABI, functionName: "decimals" }),
  ]);
  return { symbol, decimals };
}

export function erc20Balance(
  publicClient: PublicClient,
  token: Address,
  owner: Address,
): Promise<bigint> {
  return publicClient.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [owner],
  });
}

function checkedAddress(value: string): Address {
  if (!isAddress(value)) throw new Error(`invalid EVM address: "${value}"`);
  return value;
}
