import { createPublicClient, fallback, http } from "viem";
import { base } from "viem/chains";
import { createConfig, injected } from "wagmi";
import { PUBLIC_BASE_RPCS } from "./contracts";

export function resolveBaseRpcUrls(customRpcUrl?: string): string[] {
  const urls: string[] = [];
  const trimmed = customRpcUrl?.trim();
  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        urls.push(trimmed);
      }
    } catch {
      // Ignore malformed custom URL and fall back to public RPCs.
    }
  }
  for (const rpc of PUBLIC_BASE_RPCS) {
    if (!urls.includes(rpc)) urls.push(rpc);
  }
  return urls;
}

export function configuredBaseRpcUrl(): string | undefined {
  return import.meta.env.VITE_BASE_RPC_URL?.trim() || undefined;
}

function makeBaseTransport(customRpcUrl?: string) {
  const urls = resolveBaseRpcUrls(customRpcUrl ?? configuredBaseRpcUrl());
  return fallback(
    urls.map((url) => http(url, { timeout: 12_000 })),
    { rank: false },
  );
}

export function makeWagmiConfig(customRpcUrl?: string) {
  return createConfig({
    chains: [base],
    connectors: [injected()],
    transports: {
      [base.id]: makeBaseTransport(customRpcUrl),
    },
  });
}

export function makeBasePublicClient(customRpcUrl?: string) {
  return createPublicClient({
    chain: base,
    transport: makeBaseTransport(customRpcUrl),
  });
}
