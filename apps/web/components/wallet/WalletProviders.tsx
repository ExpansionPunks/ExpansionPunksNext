"use client";

import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { readPolicy } from "@/lib/read-policy";
import { walletConfig } from "@/lib/wallet-config";

export function WalletProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            ...readPolicy.wallet,
            // The viem transport already retries failed requests with backoff; three more rounds here only multiply load on a throttled RPC.
            retry: 1,
          },
        },
      }),
  );

  return (
    <WagmiProvider config={walletConfig}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
