import { isAddressEqual, parseEventLogs, type Address, type Hash, type Log } from "viem";

export const tokenEvents = [
  {
    type: "event",
    name: "Migrated",
    inputs: [
      { indexed: true, name: "owner", type: "address" },
      { indexed: true, name: "tokenId", type: "uint256" },
    ],
  },
  {
    type: "event",
    name: "RewardsHookFailed",
    inputs: [
      { indexed: true, name: "migrator", type: "address" },
      { indexed: false, name: "count", type: "uint256" },
    ],
  },
] as const;

export const distributorMigrationEvents = [
  {
    type: "event",
    name: "BaseRewardPaid",
    inputs: [
      { indexed: true, name: "migrator", type: "address" },
      { indexed: false, name: "count", type: "uint256" },
      { indexed: false, name: "amount", type: "uint256" },
    ],
  },
  {
    type: "event",
    name: "BaseRewardPending",
    inputs: [
      { indexed: true, name: "migrator", type: "address" },
      { indexed: false, name: "count", type: "uint256" },
      { indexed: false, name: "amount", type: "uint256" },
    ],
  },
  {
    type: "event",
    name: "LateMigration",
    inputs: [
      { indexed: true, name: "migrator", type: "address" },
      { indexed: false, name: "count", type: "uint256" },
    ],
  },
] as const;

/** What the migration transaction did with the base reward, read from its own logs. */
export type RewardOutcome =
  | { kind: "paid"; amountWei: bigint }
  | { kind: "pending"; amountWei: bigint }
  | { kind: "late" }
  | { kind: "hook-failed" }
  /** No reward event from this distributor. The receipt alone cannot say why. */
  | { kind: "unrecorded" };

export type MigrationOutcome = {
  hash: Hash;
  blockNumber: bigint;
  migrated: bigint[];
  reward: RewardOutcome;
};

type ReceiptLike = {
  transactionHash: Hash;
  blockNumber: bigint;
  logs: readonly Log[];
};

/**
 * Reads a confirmed migration receipt. Only logs emitted by the configured token
 * and distributor count, so a look-alike event from any other contract in the
 * same transaction cannot change what the receipt says was paid.
 */
export function readMigrationReceipt(
  receipt: ReceiptLike,
  contracts: { token: Address; rewards?: Address; migrator: Address },
): MigrationOutcome {
  const logs = [...receipt.logs];
  const fromToken = parseEventLogs({ abi: tokenEvents, logs }).filter((log) =>
    isAddressEqual(log.address, contracts.token),
  );

  const migrated = fromToken.flatMap((log) =>
    log.eventName === "Migrated" && isAddressEqual(log.args.owner, contracts.migrator)
      ? [log.args.tokenId]
      : [],
  );

  const hookFailed = fromToken.some(
    (log) => log.eventName === "RewardsHookFailed" && isAddressEqual(log.args.migrator, contracts.migrator),
  );

  return {
    hash: receipt.transactionHash,
    blockNumber: receipt.blockNumber,
    migrated,
    reward: hookFailed ? { kind: "hook-failed" } : rewardFrom(logs, contracts),
  };
}

function rewardFrom(
  logs: Log[],
  contracts: { rewards?: Address; migrator: Address },
): RewardOutcome {
  const { rewards } = contracts;
  if (!rewards) return { kind: "unrecorded" };

  const events = parseEventLogs({ abi: distributorMigrationEvents, logs }).filter(
    (log) => isAddressEqual(log.address, rewards) && isAddressEqual(log.args.migrator, contracts.migrator),
  );

  for (const log of events) {
    if (log.eventName === "BaseRewardPaid") return { kind: "paid", amountWei: log.args.amount };
    if (log.eventName === "BaseRewardPending") return { kind: "pending", amountWei: log.args.amount };
    if (log.eventName === "LateMigration") return { kind: "late" };
  }
  return { kind: "unrecorded" };
}
