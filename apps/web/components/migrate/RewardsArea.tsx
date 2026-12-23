"use client";

import { useSyncExternalStore } from "react";
import { RewardChecker } from "@/components/migrate/RewardChecker";
import { RewardsPanel } from "@/components/migrate/RewardsPanel";
import { useRewardsStatus } from "@/hooks/useRewardsStatus";
import { rewardsEnabled } from "@/lib/rewards-contracts";

/**
 * Real claims once the distributor is funded; the provisional estimate before
 * that. Funding is read from the chain (`start > 0`), so the switch happens on
 * its own when the Safe initializes the contract.
 */
export function RewardsArea({ offerConnect }: { offerConnect: boolean }) {
  const status = useRewardsStatus();
  // The distributor query is shared with the header and can resolve before this Suspense boundary
  // hydrates, so the first client render must match the server's loading line.
  const inBrowser = useSyncExternalStore(subscribeNever, () => true, () => false);
  if (!rewardsEnabled) return <RewardChecker offerConnect={offerConnect} />;
  if (!inBrowser || (status.phase === null && !status.error)) return <p className="secondary">Reading the reward contract…</p>;
  if (status.phase === "not-started" || status.error) return <RewardChecker offerConnect={offerConnect} />;
  return <RewardsPanel />;
}

const subscribeNever = () => () => {};
