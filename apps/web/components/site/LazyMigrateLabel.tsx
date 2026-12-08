"use client";

import dynamic from "next/dynamic";
import { resolveLaunchStatus } from "@/lib/launch-status";
import { stageConfig } from "@/lib/stage";

const { migrateLabel } = resolveLaunchStatus(stageConfig);

/**
 * MigrateLabel for the not-found page, fetched only when that page renders. The
 * root not-found boundary is part of every route, so a static import would put
 * the distributor read in every page's first-load JavaScript (39 KB gzipped).
 */
export const LazyMigrateLabel = dynamic(
  () => import("@/components/site/LaunchStatus").then((m) => m.MigrateLabel),
  { ssr: false, loading: () => <>{migrateLabel}</> },
);
