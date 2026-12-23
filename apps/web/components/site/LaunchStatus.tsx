"use client";

import type { ReactNode } from "react";
import { Ledger } from "@/components/ui/Ledger";
import { useDistributorState } from "@/hooks/useRewardsStatus";
import { fundingOf, resolveLaunchStatus, type LaunchStatus } from "@/lib/launch-status";
import { stageConfig } from "@/lib/stage";

/**
 * The launch status for this build and the distributor's funding. Read this; never hardcode launch progress in copy.
 * Wallet-free on purpose: these render on static pages, where reading the wallet would need a Suspense boundary.
 */
function useLaunchStatus(): LaunchStatus {
  const { phase } = useDistributorState();
  return resolveLaunchStatus(stageConfig, fundingOf(phase));
}

export function LaunchSummary() {
  const { summary, migrationOpen } = useLaunchStatus();
  return (
    <p className="launch-summary" data-open={migrationOpen}>
      {summary}
    </p>
  );
}

/** The home page's short form: a few words on whether migration is open. */
export function LaunchHeadline() {
  const { headline, migrationOpen } = useLaunchStatus();
  return (
    <p className="launch-summary" data-open={migrationOpen}>
      {headline}
    </p>
  );
}

export function LaunchLedger() {
  return <Ledger entries={useLaunchStatus().milestones} />;
}

export function MigrateLabel() {
  return <>{useLaunchStatus().migrateLabel}</>;
}

export function WhenMigrationOpen({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  return <>{useLaunchStatus().migrationOpen ? children : fallback}</>;
}
