import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeAbiParameters, encodeEventTopics, type Address, type Log } from "viem";
import { distributorMigrationEvents, readMigrationReceipt, tokenEvents } from "./migration-receipt.ts";

const TOKEN: Address = "0x1111111111111111111111111111111111111111";
const REWARDS: Address = "0x2222222222222222222222222222222222222222";
const OTHER: Address = "0x3333333333333333333333333333333333333333";
const ME: Address = "0x9a62b75708c3ab96aa52b5a624157fdacf2248a0";
const HASH = `0x${"cd".repeat(32)}` as const;

function log(address: Address, topics: readonly (string | null)[] | string[], data: `0x${string}` = "0x"): Log {
  return {
    address,
    topics: topics as Log["topics"],
    data,
    blockHash: HASH,
    blockNumber: 7n,
    logIndex: 0,
    transactionHash: HASH,
    transactionIndex: 0,
    removed: false,
  };
}

const migrated = (id: bigint, owner: Address = ME, from: Address = TOKEN) =>
  log(from, encodeEventTopics({ abi: tokenEvents, eventName: "Migrated", args: { owner, tokenId: id } }));

const hookFailed = (count: bigint) =>
  log(
    TOKEN,
    encodeEventTopics({ abi: tokenEvents, eventName: "RewardsHookFailed", args: { migrator: ME } }),
    encodeAbiParameters([{ type: "uint256" }], [count]),
  );

const reward = (
  eventName: "BaseRewardPaid" | "BaseRewardPending",
  amount: bigint,
  from: Address = REWARDS,
) =>
  log(
    from,
    encodeEventTopics({ abi: distributorMigrationEvents, eventName, args: { migrator: ME } }),
    encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [2n, amount]),
  );

const late = () =>
  log(
    REWARDS,
    encodeEventTopics({ abi: distributorMigrationEvents, eventName: "LateMigration", args: { migrator: ME } }),
    encodeAbiParameters([{ type: "uint256" }], [2n]),
  );

const read = (logs: Log[]) =>
  readMigrationReceipt(
    { transactionHash: HASH, blockNumber: 7n, logs },
    { token: TOKEN, rewards: REWARDS, migrator: ME },
  );

test("a paid batch lists every migrated ID and the amount sent", () => {
  const outcome = read([migrated(10001n), migrated(10002n), reward("BaseRewardPaid", 3_168_160_468_305_430n)]);
  assert.deepEqual(outcome.migrated, [10001n, 10002n]);
  assert.deepEqual(outcome.reward, { kind: "paid", amountWei: 3_168_160_468_305_430n });
  assert.equal(outcome.blockNumber, 7n);
});

test("a wallet that refused the ETH gets the pending outcome with the held amount", () => {
  const outcome = read([migrated(10001n), reward("BaseRewardPending", 1_584_080_234_152_715n)]);
  assert.deepEqual(outcome.reward, { kind: "pending", amountWei: 1_584_080_234_152_715n });
});

test("a migration after the reward window reads as late", () => {
  assert.deepEqual(read([migrated(10001n), late()]).reward, { kind: "late" });
});

test("a failed reward hook reads as hook-failed even with no distributor event", () => {
  assert.deepEqual(read([migrated(10001n), hookFailed(1n)]).reward, { kind: "hook-failed" });
});

test("a look-alike reward event from another contract is ignored", () => {
  const outcome = read([migrated(10001n), reward("BaseRewardPaid", 10n ** 18n, OTHER)]);
  assert.deepEqual(outcome.reward, { kind: "unrecorded" });
});

test("Migrated events from another contract or for another owner are not counted", () => {
  const outcome = read([migrated(10001n), migrated(10002n, ME, OTHER), migrated(10003n, OTHER)]);
  assert.deepEqual(outcome.migrated, [10001n]);
});
