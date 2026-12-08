/** `not-started`: the distributor has not been funded and initialized, so `start` is 0. */
export type Phase = "not-started" | "reward" | "latch" | "terminal";

export interface PhaseResult {
  phase: Phase;
  /** Unix timestamp (seconds) when the reward window ends; null before funding. */
  rewardEnds: number | null;
  /** Unix timestamp (seconds) when the latch window ends; null before funding. */
  latchEnds: number | null;
}

interface PhaseArgs {
  start: bigint;
  rewardWindow: bigint;
  latchWindow: bigint;
  now: bigint;
}

/**
 * Mirrors the contract's clock. Before `initialize`, `start` is 0, and reading
 * the windows as offsets from the epoch would report the terminal phase.
 */
export function phaseOf({ start, rewardWindow, latchWindow, now }: PhaseArgs): PhaseResult {
  if (start === BigInt(0)) return { phase: "not-started", rewardEnds: null, latchEnds: null };

  const rewardEnds = Number(start + rewardWindow);
  const latchEnds = Number(start + latchWindow);
  const phase: Phase =
    now < start + rewardWindow ? "reward" : now < start + latchWindow ? "latch" : "terminal";

  return { phase, rewardEnds, latchEnds };
}
