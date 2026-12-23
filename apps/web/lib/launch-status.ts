import type { Phase } from "./rewards-phase";
import type { StageConfig } from "./stage";

/**
 * Where the launch stands, from the stage config plus one chain fact: whether
 * the distributor is funded. Every page that talks about launch progress reads
 * this, so opening the migration on mainnet is a config change
 * (NEXT_PUBLIC_SITE_STAGE=mainnet plus its addresses) and the Safe's funding
 * transaction. No copy has to be edited.
 */
type LaunchPhase = "preparing" | "unavailable" | "funding-unknown" | "unfunded" | "open";

/** Whether the distributor has been funded and initialized, as far as this render knows. */
export type Funding = "unknown" | "unfunded" | "funded";

/** The same reading /migrate makes: `start == 0` is `not-started`, which is not funded. */
export function fundingOf(phase: Phase | null): Funding {
  if (phase === null) return "unknown";
  return phase === "not-started" ? "unfunded" : "funded";
}

type MilestoneState = "done" | "current" | "next";

type Milestone = {
  key: MilestoneKey;
  /** The step's month and year when it has one; otherwise the state word ("Done", "Now", "Next"). */
  when: string;
  title: string;
  detail: string;
  state: MilestoneState;
};

export type LaunchStatus = {
  phase: LaunchPhase;
  migrationOpen: boolean;
  /** One sentence for the home page and the migration explainer. */
  summary: string;
  /** A few words for the home page: is migration open right now? */
  headline: string;
  /** What /migrate shows instead of the app. Config alone decides it; the app handles funding itself. */
  gate: { title: string; body: string } | null;
  /** Label for links into /migrate. */
  migrateLabel: string;
  milestones: Milestone[];
};

type MilestoneKey = "votes" | "build" | "deploy" | "migration" | "winddown";

type MilestoneSource = Omit<Milestone, "state" | "when"> & {
  date?: string;
  /** Title and detail while this step is still the current one, so nothing claims it is finished early. */
  pending?: Pick<Milestone, "title" | "detail">;
};

const STATE_LABEL: Record<MilestoneState, string> = { done: "Done", current: "Now", next: "Next" };

const MILESTONES: ReadonlyArray<MilestoneSource> = [
  {
    key: "votes",
    date: "May 2026",
    title: "XIP 24 and XIP 25 pass",
    detail: "Holders voted to put the art onchain and to wind the DAO down.",
  },
  {
    key: "build",
    date: "June–December 2026",
    title: "Built and checked",
    detail: "Every punk was rebuilt by the renderer contract and checked against its original image, and the contracts were reviewed and tested before launch.",
  },
  {
    key: "deploy",
    title: "Deployed and funded on Ethereum mainnet",
    detail: "The address that deployed the collection in 2021 deployed the new contracts, anyone can check them against the published source, and the DAO treasury funded the rewards.",
    pending: {
      title: "Deployed on Ethereum mainnet, funding next",
      detail: "The address that deployed the collection in 2021 deployed the new contracts, and anyone can check them against the published source. Next, the DAO treasury funds the rewards.",
    },
  },
  {
    key: "migration",
    title: "Migration opens",
    detail: "Holders migrate their legacy punks. Every token ID stays the same.",
  },
  {
    key: "winddown",
    title: "Reward window closes",
    detail: "Base rewards are paid on migrations in the first 12 months after funding. Participation claims close at the same time.",
  },
];

const CURRENT: Record<LaunchPhase, MilestoneKey> = {
  preparing: "deploy",
  unavailable: "deploy",
  "funding-unknown": "deploy",
  unfunded: "deploy",
  open: "migration",
};

type PhaseCopy = Pick<LaunchStatus, "summary" | "headline" | "gate" | "migrateLabel">;

const UNAVAILABLE: PhaseCopy = {
  summary: "Migration is unavailable on this site right now. Nothing has changed onchain.",
  headline: "Migration is unavailable right now.",
  gate: {
    title: "Migration is unavailable right now.",
    body: "Part of this site's contract setup is missing, so the app is switched off. Your punks haven't moved.",
  },
  migrateLabel: "Your punks",
};

// No reward deadline here. Funding is all this reads from the chain, and an
// undated line can't go stale.
const OPEN: PhaseCopy = {
  summary: "Migration is open.",
  headline: "Migration is open.",
  gate: null,
  migrateLabel: "Migrate your punks",
};

// Shown while the funding read is in flight or has failed, so it must be true
// whether or not the treasury has funded the contract yet.
const FUNDING_UNKNOWN: PhaseCopy = {
  summary: "Migration opens once the DAO treasury funds the reward contract. The migration app shows whether it has.",
  headline: "Checking whether migration is open…",
  gate: null,
  migrateLabel: "Your punks",
};

const UNFUNDED: PhaseCopy = {
  summary: "The contracts are deployed. Migration opens once the DAO treasury funds the reward contract.",
  headline: "Migration is not yet open.",
  gate: null,
  migrateLabel: "Your punks",
};

const COPY: Record<LaunchPhase, PhaseCopy> = {
  preparing: {
    summary: "Migration hasn't opened yet. The contracts are deployed on Ethereum. It opens once they have been checked in public and the DAO treasury has funded the rewards.",
    headline: "Migration is not yet open.",
    gate: {
      title: "Migration hasn't opened yet.",
      body: "This page becomes the migration app once the DAO treasury funds the rewards. Until then it won't ask you to sign anything.",
    },
    migrateLabel: "Your punks",
  },
  unavailable: UNAVAILABLE,
  "funding-unknown": FUNDING_UNKNOWN,
  unfunded: UNFUNDED,
  open: OPEN,
};

// The site ships as its mainnet self, so a testnet build reads exactly like
// mainnet in the same state.
function launchPhaseOf(config: Pick<StageConfig, "stage" | "migrationEnabled">, funding: Funding): LaunchPhase {
  if (config.stage === "content") return "preparing";
  if (!config.migrationEnabled) return "unavailable";
  return funding === "funded" ? "open" : funding === "unfunded" ? "unfunded" : "funding-unknown";
}

/** Server renders cannot read the chain, so they leave `funding` unknown and never claim migration is open. */
export function resolveLaunchStatus(
  config: Pick<StageConfig, "stage" | "migrationEnabled">,
  funding: Funding = "unknown",
): LaunchStatus {
  const phase = launchPhaseOf(config, funding);
  const currentIndex = MILESTONES.findIndex((milestone) => milestone.key === CURRENT[phase]);

  return {
    phase,
    migrationOpen: phase === "open",
    ...COPY[phase],
    milestones: MILESTONES.map(({ date, pending, ...milestone }, index) => {
      const state: MilestoneState =
        index < currentIndex ? "done" : index === currentIndex ? "current" : "next";
      const copy = state === "current" && pending ? { ...milestone, ...pending } : milestone;
      return { ...copy, state, when: date ?? STATE_LABEL[state] };
    }),
  };
}
