/**
 * The pre-launch reward checker. Data is the final tree's preview copied into
 * public/rewards-preview/ by scripts/copy-rewards-preview.mjs: an index with the
 * pools and snapshot, plus 16 shards keyed by the first hex digit of an address.
 */

export const PREVIEW_BASE_URL = "/rewards-preview";
const PREVIEW_SCHEMA = "xpunks-participation-preview/1";

export type RuleId =
  | "minter" | "minted_volume" | "token_days" | "diamond_hand" | "held_1y" | "held_2y"
  | "held_3y" | "since_mint" | "held_through_bear" | "voted_1" | "voted_3" | "voted_7"
  | "voted_12" | "vote_rate" | "authored" | "governance_span" | "contentious";

/** Labels for the rubric's rules, in rubric order (`docs/rewards/participation-rubric-v1.json`). */
export const RULES: Record<RuleId, { label: string }> = {
  minter: { label: "Minted at least one xPunk" },
  minted_volume: { label: "Each punk minted" },
  token_days: { label: "Time held, added up across every punk" },
  diamond_hand: { label: "Held at the snapshot and never sold or sent one away" },
  held_1y: { label: "Held one punk for a year without a break" },
  held_2y: { label: "Held one punk for two years without a break" },
  held_3y: { label: "Held one punk for three years without a break" },
  since_mint: { label: "Held a punk it minted up to the snapshot" },
  held_through_bear: { label: "Held one punk from June 2022 to June 2023" },
  voted_1: { label: "Voted on a proposal" },
  voted_3: { label: "Voted on 3 or more proposals" },
  voted_7: { label: "Voted on 7 or more proposals" },
  voted_12: { label: "Voted on 12 or more proposals" },
  vote_rate: { label: "Share of proposals voted on" },
  authored: { label: "Wrote a proposal" },
  governance_span: { label: "First and last vote a year or more apart" },
  contentious: { label: "Voted on close proposals" },
};

export type PreviewIndex = {
  provisional: boolean;
  snapshot: { block: number; iso: string };
  treasury: { block: number; blockTimestamp: string };
  basePerPunkWei: bigint;
  participationTotalWei: bigint;
  minPayoutWei: bigint;
  recipientCount: number;
  rules: RuleId[];
};

type ShardEntry = { participationWei: bigint; ruleMask: number };

type ParticipationEstimate =
  | { kind: "not-scored" }
  | { kind: "below-minimum"; minimumWei: bigint; rules: RuleId[] }
  | { kind: "estimate"; amountWei: bigint; rules: RuleId[] };

export type RewardPreview = {
  participation: ParticipationEstimate;
  base: { perPunkWei: bigint; punks: number; totalWei: bigint };
};

class PreviewFormatError extends Error {
  override name = "PreviewFormatError";
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function weiField(value: unknown, field: string): bigint {
  if (typeof value !== "string" || !/^\d+$/.test(value)) throw new PreviewFormatError(`${field} is not a wei string`);
  return BigInt(value);
}

function numberField(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new PreviewFormatError(`${field} is not a number`);
  return value;
}

export function parsePreviewIndex(raw: unknown): PreviewIndex {
  if (!isRecord(raw) || raw.schema !== PREVIEW_SCHEMA) throw new PreviewFormatError("unknown preview schema");
  const { snapshot, treasury, pools, rules } = raw;
  if (!isRecord(snapshot) || !isRecord(treasury) || !isRecord(pools) || !Array.isArray(rules)) {
    throw new PreviewFormatError("preview index is missing a section");
  }

  const ruleOrder = rules.map((rule, bit) => {
    if (!isRecord(rule) || rule.bit !== bit || typeof rule.id !== "string" || !(rule.id in RULES)) {
      throw new PreviewFormatError(`rule ${bit} is not a known rubric rule`);
    }
    return rule.id as RuleId;
  });

  return {
    provisional: raw.provisional === true,
    snapshot: { block: numberField(snapshot.block, "snapshot.block"), iso: String(snapshot.iso) },
    treasury: {
      block: numberField(treasury.block, "treasury.block"),
      blockTimestamp: String(treasury.blockTimestamp),
    },
    basePerPunkWei: weiField(pools.basePerPunkWei, "basePerPunkWei"),
    participationTotalWei: weiField(pools.participationTotalWei, "participationTotalWei"),
    minPayoutWei: weiField(raw.minPayoutWei, "minPayoutWei"),
    recipientCount: numberField(raw.recipientCount, "recipientCount"),
    rules: ruleOrder,
  };
}

export const shardKey = (address: string) => address.toLowerCase().slice(2, 3);

/** The shard row for one address, or null when the wallet has no score. */
export function shardEntryFor(shard: unknown, address: string): ShardEntry | null {
  if (!isRecord(shard)) throw new PreviewFormatError("shard is not an object");
  const row = shard[address.toLowerCase()];
  if (row === undefined) return null;
  if (!Array.isArray(row) || row.length !== 5) throw new PreviewFormatError("shard row has the wrong shape");
  return { participationWei: weiField(row[0], "participationWei"), ruleMask: numberField(row[4], "ruleMask") };
}

function rulesIn(mask: number, order: readonly RuleId[]): RuleId[] {
  return order.filter((_, bit) => (mask & (1 << bit)) !== 0);
}

export function rewardPreview(index: PreviewIndex, entry: ShardEntry | null, legacyPunks: number): RewardPreview {
  const base = {
    perPunkWei: index.basePerPunkWei,
    punks: legacyPunks,
    totalWei: index.basePerPunkWei * BigInt(legacyPunks),
  };
  if (!entry) return { participation: { kind: "not-scored" }, base };

  const rules = rulesIn(entry.ruleMask, index.rules);
  const participation: ParticipationEstimate =
    entry.participationWei === BigInt(0)
      ? { kind: "below-minimum", minimumWei: index.minPayoutWei, rules }
      : { kind: "estimate", amountWei: entry.participationWei, rules };
  return { participation, base };
}
