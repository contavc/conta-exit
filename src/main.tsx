import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { App } from "./App";
import { DEFAULT_BASE_RPC } from "./lib/contracts";
import { makeWagmiConfig } from "./lib/wagmi";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1 },
  },
});

function Root() {
  const [rpcUrl, setRpcUrl] = useState(DEFAULT_BASE_RPC);
  const config = useMemo(() => makeWagmiConfig(rpcUrl), [rpcUrl]);

  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <App rpcUrl={rpcUrl} onRpcChange={setRpcUrl} />
      </QueryClientProvider>
    </WagmiProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
