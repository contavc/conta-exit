import { createPublicClient, http } from "viem";
import { base } from "viem/chains";
import { createConfig, injected } from "wagmi";
import { DEFAULT_BASE_RPC } from "./contracts";

export function makeWagmiConfig(rpcUrl: string = DEFAULT_BASE_RPC) {
  return createConfig({
    chains: [base],
    connectors: [injected()],
    transports: {
      [base.id]: http(rpcUrl),
    },
  });
}

export function makeBasePublicClient(rpcUrl: string = DEFAULT_BASE_RPC) {
  return createPublicClient({
    chain: base,
    transport: http(rpcUrl),
  });
}
