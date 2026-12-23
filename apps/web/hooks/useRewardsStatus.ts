"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { zeroAddress, type Address } from "viem";
import { useConfig } from "wagmi";
import { getBlock, multicall } from "wagmi/actions";
import { useViewerWallet } from "@/components/wallet/useViewerWallet";
import { CHAIN_STATE, readPolicy } from "@/lib/read-policy";
import { rewardsContract } from "@/lib/rewards-contracts";
import { phaseOf, type PhaseResult } from "@/lib/rewards-phase";
import { matchesDistributorToken, stageConfig } from "@/lib/stage";

export type DistributorState = {
  /** False while the read is still loading. */
  ready: boolean;
  error: boolean;
  refetch: () => void;
  phase: PhaseResult["phase"] | null;
  rewardEnds: number | null;
  latchEnds: number | null;
  basePerPunk: bigint | null;
  merkleRoot: `0x${string}` | null;
  participationTotal: bigint | null;
  totalYear1: bigint | null;
  swept: boolean | null;
  sweepAddress: `0x${string}` | null;
};

export type RewardsStatus = DistributorState & {
  migratedCount: bigint | null;
  pending: bigint | null;
  participationClaimed: boolean | null;
  latchClaimed: boolean | null;
};

const { address: distributor, abi, chainId } = rewardsContract;
const enabled = distributor !== undefined;

/**
 * Anchors phase evaluation to Ethereum's latest block.timestamp rather than raw
 * browser wall-clock time, ticking every 1 s within an hour of a boundary (30 s otherwise).
 */
function useChainNowSeconds(
  anchor: { chainTimestamp: bigint; fetchedAtMs: number } | null,
  rewardBoundary: bigint | null,
  latchBoundary: bigint | null,
) {
  const [tickMs, setTickMs] = useState(() => Date.now());
  const now = anchor
    ? anchor.chainTimestamp + BigInt(Math.max(0, Math.floor((tickMs - anchor.fetchedAtMs) / 1000)))
    : BigInt(Math.floor(tickMs / 1000));
  const nearBoundary =
    (rewardBoundary !== null && Math.abs(Number(rewardBoundary - now)) < 3600) ||
    (latchBoundary !== null && Math.abs(Number(latchBoundary - now)) < 3600);

  useEffect(() => {
    const id = setInterval(() => setTickMs(Date.now()), nearBoundary ? 1_000 : 30_000);
    return () => clearInterval(id);
  }, [nearBoundary]);

  return now;
}

/**
 * The distributor's own state: funding, the clock and the pool totals. One
 * multicall + latest block timestamp, shared by every page through the same query.
 */
export function useDistributorState(): DistributorState {
  const config = useConfig();

  const global = useQuery({
    queryKey: [CHAIN_STATE, "distributor", chainId, distributor],
    enabled,
    ...readPolicy.distributor,
    queryFn: async () => {
      const target = { address: distributor!, abi } as const;
      const [calls, block] = await Promise.all([
        multicall(config, {
          chainId,
          allowFailure: false,
          contracts: [
            { ...target, functionName: "start" },
            { ...target, functionName: "REWARD_WINDOW" },
            { ...target, functionName: "LATCH_WINDOW" },
            { ...target, functionName: "basePerPunk" },
            { ...target, functionName: "merkleRoot" },
            { ...target, functionName: "participationTotal" },
            { ...target, functionName: "totalYear1" },
            { ...target, functionName: "swept" },
            { ...target, functionName: "sweepAddress" },
            { ...target, functionName: "token" },
          ],
        }),
        getBlock(config, { chainId, blockTag: "latest" }),
      ]);
      if (stageConfig.migrationEnabled && !matchesDistributorToken(stageConfig, calls[0], calls[9])) {
        throw new Error("The distributor and migration addresses do not match.");
      }
      return {
        calls,
        anchor: { chainTimestamp: block.timestamp, fetchedAtMs: Date.now() },
      };
    },
  });

  const [start, rewardWindow, latchWindow, basePerPunk, merkleRoot, participationTotal, totalYear1, swept, sweepAddress] =
    global.data?.calls ?? [];

  const anchor = global.data?.anchor ?? null;
  const rewardBoundary = start !== undefined && start > BigInt(0) && rewardWindow !== undefined ? start + rewardWindow : null;
  const latchBoundary = start !== undefined && start > BigInt(0) && latchWindow !== undefined ? start + latchWindow : null;
  const now = useChainNowSeconds(anchor, rewardBoundary, latchBoundary);

  const clock =
    !global.isError && anchor && start !== undefined && rewardWindow !== undefined && latchWindow !== undefined
      ? phaseOf({ start, rewardWindow, latchWindow, now })
      : null;

  return {
    ready: !enabled || !global.isLoading,
    error: enabled && global.isError,
    refetch: () => void global.refetch(),
    phase: clock?.phase ?? null,
    rewardEnds: clock?.rewardEnds ?? null,
    latchEnds: clock?.latchEnds ?? null,
    basePerPunk: basePerPunk ?? null,
    merkleRoot: merkleRoot ?? null,
    participationTotal: participationTotal ?? null,
    totalYear1: totalYear1 ?? null,
    swept: swept ?? null,
    sweepAddress: sweepAddress ?? null,
  };
}

/** Distributor state plus, when a wallet is present, that wallet's balances. Two multicalls. */
export function useRewardsStatus(): RewardsStatus {
  const { address } = useViewerWallet();
  const config = useConfig();
  const global = useDistributorState();
  const userEnabled = enabled && address !== undefined;

  const user = useQuery({
    queryKey: [CHAIN_STATE, "rewards-wallet", chainId, distributor, address],
    enabled: userEnabled,
    ...readPolicy.wallet,
    queryFn: () => {
      const target = { address: distributor!, abi } as const;
      const wallet: Address = address ?? zeroAddress;
      return multicall(config, {
        chainId,
        allowFailure: false,
        contracts: [
          { ...target, functionName: "migratedCount", args: [wallet] },
          { ...target, functionName: "pending", args: [wallet] },
          { ...target, functionName: "participationClaimed", args: [wallet] },
          { ...target, functionName: "latchClaimed", args: [wallet] },
        ],
      });
    },
  });

  const [migratedCount, pending, participationClaimed, latchClaimed] = user.data ?? [];

  return {
    ...global,
    ready: global.ready && (!userEnabled || !user.isLoading),
    error: global.error || (userEnabled && user.isError),
    refetch: () => {
      global.refetch();
      void user.refetch();
    },
    migratedCount: userEnabled ? (migratedCount ?? null) : null,
    pending: userEnabled ? (pending ?? null) : null,
    participationClaimed: userEnabled ? (participationClaimed ?? null) : null,
    latchClaimed: userEnabled ? (latchClaimed ?? null) : null,
  };
}
