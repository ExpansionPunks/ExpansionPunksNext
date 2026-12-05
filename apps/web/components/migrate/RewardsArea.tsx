"use client";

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
  if (!rewardsEnabled) return <RewardChecker offerConnect={offerConnect} />;
  if (status.phase === null && !status.error) return <p className="secondary">Reading the reward contract…</p>;
  if (status.phase === "not-started" || status.error) return <RewardChecker offerConnect={offerConnect} />;
  return <RewardsPanel />;
}
