"use client";

import type { Address, Hash } from "viem";
import { usePublicClient, useWalletClient } from "wagmi";
import { activeMigrationContracts, legacyMigrationAbi, onchainMigrationAbi } from "@/lib/migration-contracts";

export type MigrationSigner = {
  approve: () => Promise<Hash>;
  migrate: (batch: readonly bigint[]) => Promise<Hash>;
};

async function devTransaction(body: Record<string, unknown>): Promise<Hash> {
  const response = await fetch("/api/dev-wallet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = (await response.json()) as { error?: string; hash?: Hash };
  if (!response.ok || !result.hash) throw new Error(result.error ?? "Development transaction failed.");
  return result.hash;
}

/**
 * Sends the two migration transactions. The migration is simulated first, so a
 * batch that would revert (a punk sold since it was chosen, a missing approval)
 * fails with a readable reason before the wallet opens. No gas limit is set:
 * the wallet's estimate runs the real reward hook, so it cannot under-fund it.
 *
 * `devSigner` is the development-only `?wallet=` viewer, which signs through
 * /api/dev-wallet on the server. It never runs in a production build.
 */
export function useMigrationSigner(owner: Address | undefined, devSigner: boolean): MigrationSigner | null {
  const { chainId } = activeMigrationContracts;
  const { data: walletClient } = useWalletClient({ chainId });
  const publicClient = usePublicClient({ chainId });
  const legacy = activeMigrationContracts.legacy;
  const current = activeMigrationContracts.current;

  if (!owner || !publicClient || !legacy || !current) return null;

  if (devSigner) {
    return {
      approve: () => devTransaction({ action: "approve", address: owner }),
      migrate: (batch) => devTransaction({ action: "migrate", address: owner, tokenIds: batch.map(String) }),
    };
  }
  if (!walletClient) return null;

  return {
    approve: () =>
      walletClient.writeContract({
        account: owner,
        address: legacy,
        abi: legacyMigrationAbi,
        functionName: "setApprovalForAll",
        args: [current, true],
      }),
    migrate: async (batch) => {
      if (batch.length === 1) {
        const { request } = await publicClient.simulateContract({
          account: owner,
          address: current,
          abi: onchainMigrationAbi,
          functionName: "migrate",
          args: [batch[0]],
        });
        return walletClient.writeContract(request);
      }
      const { request } = await publicClient.simulateContract({
        account: owner,
        address: current,
        abi: onchainMigrationAbi,
        functionName: "migrateBatch",
        args: [[...batch]],
      });
      return walletClient.writeContract(request);
    },
  };
}
