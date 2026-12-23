import assert from "node:assert/strict";
import { test } from "node:test";
import {
  effectiveSelection,
  flowReducer,
  initialFlow,
  MIGRATION_CAP,
  parsePendingRecord,
  pendingRecordOf,
  serializePendingRecord,
  stepMarks,
  visibleStep,
  type FlowEvent,
  type FlowState,
} from "./migration-flow.ts";

const HASH = `0x${"ab".repeat(32)}` as const;
const OWNER = "0x9A62b75708c3ab96aa52b5a624157FdaCf2248a0";
const ids = (...values: number[]) => values.map(BigInt);
const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => BigInt(from + i));
const outcome = { hash: HASH, blockNumber: 1n, migrated: ids(10001), reward: { kind: "late" as const } };

const run = (events: FlowEvent[], from: FlowState = initialFlow) => events.reduce(flowReducer, from);

test("before the wallet and inventory are ready the holder sees Connect", () => {
  assert.equal(visibleStep(initialFlow, false), "connect");
  assert.equal(visibleStep(initialFlow, true), "choose");
});

test("the default selection is the first 25 eligible punks", () => {
  const eligible = range(10000, 40);
  assert.deepEqual(effectiveSelection(null, eligible), range(10000, MIGRATION_CAP));
});

test("a 26th punk cannot be added to a full selection", () => {
  const eligible = range(10000, 30);
  const state = run([{ type: "toggle", id: 10029n, eligible }]);
  assert.equal(state.step, "choose");
  assert.deepEqual(effectiveSelection(state.step === "choose" ? state.picked : null, eligible), range(10000, 25));
});

test("a partial selection reaches review with exactly the chosen punks", () => {
  const eligible = ids(10001, 10002, 10003);
  const state = run([
    { type: "clear" },
    { type: "toggle", id: 10003n, eligible },
    { type: "toggle", id: 10001n, eligible },
    { type: "review", eligible },
  ]);
  assert.deepEqual(state, { step: "review", batch: ids(10001, 10003) });
});

test("review with nothing selected stays on choose", () => {
  const eligible = ids(10001);
  assert.equal(run([{ type: "clear" }, { type: "review", eligible }]).step, "choose");
});

test("a punk that left the wallet drops out of the selection", () => {
  const picked = ids(10001, 10002);
  assert.deepEqual(effectiveSelection(picked, ids(10002, 10003)), ids(10002));
});

test("going back from review keeps the holder's selection", () => {
  const eligible = ids(10001, 10002, 10003);
  const state = run([
    { type: "clear" },
    { type: "toggle", id: 10002n, eligible },
    { type: "review", eligible },
    { type: "back" },
  ]);
  assert.deepEqual(state, { step: "choose", picked: ids(10002) });
});

test("without approval, confirm goes approve then migrate then done", () => {
  const eligible = ids(10001);
  const confirmed = run([
    { type: "review", eligible },
    { type: "sign", action: "approve" },
    { type: "sent", hash: HASH },
    { type: "approval-confirmed" },
  ]);
  assert.equal(confirmed.step, "migrate");
  assert.equal(confirmed.step === "migrate" && confirmed.tx.status, "ready");

  const done = run(
    [{ type: "sign", action: "migrate" }, { type: "sent", hash: HASH }, { type: "migration-confirmed", outcome }],
    confirmed,
  );
  assert.equal(done.step, "done");
});

test("with approval already granted, confirm goes straight to migrate and Approve reads not needed", () => {
  const eligible = ids(10001);
  const state = run([{ type: "review", eligible }, { type: "sign", action: "migrate" }]);
  assert.equal(state.step, "migrate");
  const marks = stepMarks(state, true, true);
  assert.equal(marks.approve, "not-needed");
  assert.equal(marks.migrate, "current");
  assert.equal(marks.review, "complete");
});

test("an approval done in this flow is marked complete, not skipped", () => {
  const state = run([
    { type: "review", eligible: ids(10001) },
    { type: "sign", action: "approve" },
    { type: "sent", hash: HASH },
    { type: "approval-confirmed" },
  ]);
  assert.equal(stepMarks(state, true, true).approve, "complete");
});

test("a rejected signature keeps the batch and allows a retry", () => {
  const failed = run([
    { type: "review", eligible: ids(10001, 10002) },
    { type: "sign", action: "migrate" },
    { type: "failed", failure: { kind: "rejected" } },
  ]);
  assert.equal(failed.step === "migrate" && failed.tx.status, "failed");
  const retried = flowReducer(failed, { type: "sign", action: "migrate" });
  assert.equal(retried.step === "migrate" && retried.tx.status, "signing");
  assert.deepEqual(retried.step === "migrate" && retried.batch, ids(10001, 10002));
});

test("a reverted transaction keeps its hash for the explorer link", () => {
  const failed = run([
    { type: "review", eligible: ids(10001) },
    { type: "sign", action: "migrate" },
    { type: "sent", hash: HASH },
    { type: "failed", failure: { kind: "reverted", reason: "not-owner", at: "mined" } },
  ]);
  assert.equal(failed.step === "migrate" && failed.tx.status === "failed" && failed.tx.hash, HASH);
});

test("nothing can change the selection while a transaction is in flight", () => {
  const pending = run([
    { type: "review", eligible: ids(10001) },
    { type: "sign", action: "migrate" },
    { type: "sent", hash: HASH },
  ]);
  assert.deepEqual(flowReducer(pending, { type: "back" }), pending);
  assert.deepEqual(flowReducer(pending, { type: "sign", action: "migrate" }), pending);
});

test("a pending migration survives a reload through its stored record", () => {
  const pending = run([
    { type: "review", eligible: ids(10001, 10002) },
    { type: "sign", action: "migrate" },
    { type: "sent", hash: HASH },
  ]);
  const record = pendingRecordOf(pending, OWNER, 1_000);
  assert.ok(record);

  const restored = parsePendingRecord(serializePendingRecord(record), 2_000);
  assert.ok(restored);
  const resumed = flowReducer(initialFlow, { type: "resume", record: restored });
  assert.equal(resumed.step, "migrate");
  assert.deepEqual(resumed.step === "migrate" && resumed.batch, ids(10001, 10002));
  assert.equal(resumed.step === "migrate" && resumed.tx.status === "pending" && resumed.tx.hash, HASH);
});

test("a resumed approval waits for the holder before the migration is sent", () => {
  const record = { action: "approve" as const, hash: HASH, batch: ids(10001), owner: OWNER, sentAt: 0 };
  const state = run([{ type: "resume", record }, { type: "approval-confirmed" }]);
  assert.equal(state.step === "migrate" && state.tx.status, "ready");
});

test("only a pending transaction is stored", () => {
  const review = run([{ type: "review", eligible: ids(10001) }]);
  assert.equal(pendingRecordOf(review, OWNER, 0), null);
});

test("stored records that are malformed, stale or out of range are ignored", () => {
  const good = { v: 1, action: "migrate", hash: HASH, batch: ["10001"], owner: OWNER, sentAt: 0 };
  assert.ok(parsePendingRecord(JSON.stringify(good), 1));
  assert.equal(parsePendingRecord("{not json", 1), null);
  assert.equal(parsePendingRecord(JSON.stringify({ ...good, v: 2 }), 1), null);
  assert.equal(parsePendingRecord(JSON.stringify({ ...good, hash: "0x12" }), 1), null);
  assert.equal(parsePendingRecord(JSON.stringify({ ...good, batch: ["9999"] }), 1), null);
  assert.equal(parsePendingRecord(JSON.stringify({ ...good, batch: [] }), 1), null);
  assert.equal(parsePendingRecord(JSON.stringify(good), 8 * 24 * 60 * 60 * 1000), null);
});

test("stopping the wait returns to choose with the same punks", () => {
  const record = { action: "migrate" as const, hash: HASH, batch: ids(10007), owner: OWNER, sentAt: 0 };
  const state = run([{ type: "resume", record }, { type: "stop-waiting" }]);
  assert.deepEqual(state, { step: "choose", picked: ids(10007) });
});

test("after done, the next batch starts from the default selection", () => {
  const done: FlowState = { step: "done", batch: ids(10001), outcome };
  assert.deepEqual(flowReducer(done, { type: "next-batch" }), initialFlow);
});

test("the indicator marks earlier steps complete and later ones upcoming", () => {
  const review = run([{ type: "review", eligible: ids(10001) }]);
  const marks = stepMarks(review, true, false);
  assert.deepEqual(marks, {
    connect: "complete",
    choose: "complete",
    review: "current",
    approve: "upcoming",
    migrate: "upcoming",
    done: "upcoming",
  });
});

test("a sped-up transaction is followed under its new hash", () => {
  const replacement = `0x${"ef".repeat(32)}` as const;
  const state = run([
    { type: "review", eligible: ids(10001) },
    { type: "sign", action: "migrate" },
    { type: "sent", hash: HASH },
    { type: "replaced", hash: replacement },
  ]);
  assert.equal(pendingRecordOf(state, OWNER, 0)?.hash, replacement);
});

test("at the cap, adding a punk never silently swaps out one already chosen", () => {
  const eligible = range(10000, 30);
  const state = run([
    { type: "toggle", id: 10003n, eligible },
    { type: "toggle", id: 10025n, eligible },
    { type: "toggle", id: 10003n, eligible },
  ]);
  const selection = effectiveSelection(state.step === "choose" ? state.picked : null, eligible);
  assert.equal(selection.length, 25);
  assert.ok(selection.includes(10025n));
  assert.ok(!selection.includes(10003n));
});
