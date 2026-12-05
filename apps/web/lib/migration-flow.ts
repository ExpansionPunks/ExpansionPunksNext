import type { Hash } from "viem";
import type { MigrationOutcome } from "./migration-receipt";
import type { TxFailure } from "./tx-errors";

/** Per-transaction cap. Mirrors `MAX_BATCH_SIZE` in ExpansionPunksOnchain. */
export const MIGRATION_CAP = 25;

export const STEPS = ["connect", "choose", "review", "approve", "migrate", "done"] as const;
export type Step = (typeof STEPS)[number];

/** The punks one migration transaction moves. Never empty, never above the cap. */
export type Batch = readonly bigint[];

type Tx =
  | { status: "signing" }
  | { status: "pending"; hash: Hash; resumed: boolean }
  | { status: "failed"; failure: TxFailure; hash?: Hash };

/**
 * Where the holder is. `connect` is not a state: it is what `choose` looks like
 * before the wallet, network and inventory are ready (see `visibleStep`).
 *
 * `review` is a stop the holder has to ask for. Migration burns the legacy
 * token and nothing can reverse it, so the screen before the wallet opens is
 * always a deliberate one.
 */
export type FlowState =
  | { step: "choose"; picked: Batch | null }
  | { step: "review"; batch: Batch }
  | { step: "approve"; batch: Batch; tx: Tx }
  | {
      step: "migrate";
      batch: Batch;
      /** `ready`: approval confirmed, waiting for the holder to send the migration. */
      tx: Tx | { status: "ready" };
      approvedHere: boolean;
    }
  | { step: "done"; batch: Batch; outcome: MigrationOutcome };

export type FlowEvent =
  | { type: "toggle"; id: bigint; eligible: readonly bigint[] }
  | { type: "select-first"; eligible: readonly bigint[] }
  | { type: "clear" }
  | { type: "review"; eligible: readonly bigint[] }
  | { type: "back" }
  | { type: "sign"; action: "approve" | "migrate" }
  | { type: "sent"; hash: Hash }
  /** The wallet sped up the transaction; follow the new hash. */
  | { type: "replaced"; hash: Hash }
  | { type: "failed"; failure: TxFailure }
  | { type: "approval-confirmed" }
  | { type: "migration-confirmed"; outcome: MigrationOutcome }
  | { type: "resume"; record: PendingRecord }
  | { type: "stop-waiting" }
  | { type: "next-batch" };

export const initialFlow: FlowState = { step: "choose", picked: null };

/** `null` means "the first 25 eligible": the default until the holder edits it. */
export function effectiveSelection(picked: Batch | null, eligible: readonly bigint[]): Batch {
  if (picked === null) return eligible.slice(0, MIGRATION_CAP);
  const wanted = new Set(picked);
  return eligible.filter((id) => wanted.has(id)).slice(0, MIGRATION_CAP);
}

function toggled(picked: Batch | null, id: bigint, eligible: readonly bigint[]): Batch {
  const current = effectiveSelection(picked, eligible);
  if (current.includes(id)) return current.filter((value) => value !== id);
  if (current.length >= MIGRATION_CAP || !eligible.includes(id)) return current;
  return eligible.filter((value) => value === id || current.includes(value));
}

const busy = (tx: Tx | { status: "ready" }) => tx.status === "signing" || tx.status === "pending";

export function flowReducer(state: FlowState, event: FlowEvent): FlowState {
  switch (event.type) {
    case "toggle":
      return state.step === "choose"
        ? { step: "choose", picked: toggled(state.picked, event.id, event.eligible) }
        : state;

    case "select-first":
      return state.step === "choose" ? { step: "choose", picked: null } : state;

    case "clear":
      return state.step === "choose" ? { step: "choose", picked: [] } : state;

    case "review": {
      if (state.step !== "choose") return state;
      const batch = effectiveSelection(state.picked, event.eligible);
      return batch.length > 0 ? { step: "review", batch } : state;
    }

    case "back":
      if (state.step === "review") return { step: "choose", picked: state.batch };
      if ((state.step === "approve" || state.step === "migrate") && !busy(state.tx)) {
        return { step: "choose", picked: state.batch };
      }
      return state;

    case "sign":
      if (event.action === "approve") {
        const canApprove =
          state.step === "review" || (state.step === "approve" && state.tx.status === "failed");
        return canApprove ? { step: "approve", batch: state.batch, tx: { status: "signing" } } : state;
      }
      if (state.step === "review") {
        return { step: "migrate", batch: state.batch, tx: { status: "signing" }, approvedHere: false };
      }
      if (state.step === "migrate" && !busy(state.tx)) {
        return { ...state, tx: { status: "signing" } };
      }
      return state;

    case "sent":
      if ((state.step === "approve" || state.step === "migrate") && state.tx.status === "signing") {
        return { ...state, tx: { status: "pending", hash: event.hash, resumed: false } };
      }
      return state;

    case "replaced":
      if ((state.step === "approve" || state.step === "migrate") && state.tx.status === "pending") {
        return { ...state, tx: { ...state.tx, hash: event.hash } };
      }
      return state;

    case "failed":
      if ((state.step === "approve" || state.step === "migrate") && busy(state.tx)) {
        const hash = state.tx.status === "pending" ? state.tx.hash : undefined;
        return { ...state, tx: { status: "failed", failure: event.failure, hash } };
      }
      return state;

    case "approval-confirmed":
      return state.step === "approve" && state.tx.status === "pending"
        ? { step: "migrate", batch: state.batch, tx: { status: "ready" }, approvedHere: true }
        : state;

    case "migration-confirmed":
      return state.step === "migrate" && state.tx.status === "pending"
        ? { step: "done", batch: state.batch, outcome: event.outcome }
        : state;

    case "resume": {
      if (state.step !== "choose") return state;
      const tx: Tx = { status: "pending", hash: event.record.hash, resumed: true };
      return event.record.action === "approve"
        ? { step: "approve", batch: event.record.batch, tx }
        : { step: "migrate", batch: event.record.batch, tx, approvedHere: false };
    }

    case "stop-waiting":
      return (state.step === "approve" || state.step === "migrate") && state.tx.status === "pending"
        ? { step: "choose", picked: state.batch }
        : state;

    case "next-batch":
      return state.step === "done" ? initialFlow : state;
  }
}

/** The step the indicator marks as current. */
export function visibleStep(state: FlowState, environmentReady: boolean): Step {
  if (state.step === "choose" && !environmentReady) return "connect";
  return state.step;
}

export type StepMark = "complete" | "current" | "upcoming" | "not-needed";

/**
 * How each step reads in the indicator. Approve is "not needed" when the
 * legacy approval was already in place, so the holder sees why it was skipped
 * instead of a step that silently never happens.
 */
export function stepMarks(state: FlowState, environmentReady: boolean, approved: boolean): Record<Step, StepMark> {
  const current = visibleStep(state, environmentReady);
  const currentIndex = STEPS.indexOf(current);
  const approvalSkipped =
    (state.step === "migrate" && !state.approvedHere) ||
    (state.step === "done" && approved) ||
    ((state.step === "choose" || state.step === "review") && approved);

  const marks = {} as Record<Step, StepMark>;
  STEPS.forEach((step, index) => {
    if (step === "approve" && approvalSkipped && current !== "approve") {
      marks[step] = "not-needed";
    } else if (index < currentIndex) {
      marks[step] = "complete";
    } else if (index === currentIndex) {
      marks[step] = "current";
    } else {
      marks[step] = "upcoming";
    }
  });
  return marks;
}

/** A transaction this page sent and has not seen confirmed. Survives a reload. */
type PendingRecord = {
  action: "approve" | "migrate";
  hash: Hash;
  batch: Batch;
  owner: string;
  sentAt: number;
};

const RECORD_VERSION = 1;
const RECORD_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const pendingRecordKey = (chainId: number) => `xpunks:migrate:pending:v${RECORD_VERSION}:${chainId}`;

export function pendingRecordOf(state: FlowState, owner: string, now: number): PendingRecord | null {
  if ((state.step !== "approve" && state.step !== "migrate") || state.tx.status !== "pending") return null;
  return { action: state.step, hash: state.tx.hash, batch: state.batch, owner, sentAt: now };
}

export function serializePendingRecord(record: PendingRecord): string {
  return JSON.stringify({ ...record, v: RECORD_VERSION, batch: record.batch.map(String) });
}

/** Storage is outside the app, so anything in it is parsed, not trusted. */
export function parsePendingRecord(raw: string | null, now: number): PendingRecord | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const { v, action, hash, batch, owner, sentAt } = record;

  if (v !== RECORD_VERSION) return null;
  if (action !== "approve" && action !== "migrate") return null;
  if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) return null;
  if (typeof owner !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(owner)) return null;
  if (typeof sentAt !== "number" || now - sentAt > RECORD_MAX_AGE_MS) return null;
  if (!Array.isArray(batch) || batch.length === 0 || batch.length > MIGRATION_CAP) return null;
  if (!batch.every((id) => typeof id === "string" && /^1\d{4}$/.test(id))) return null;

  return { action, hash: hash as Hash, batch: batch.map((id: string) => BigInt(id)), owner, sentAt };
}
