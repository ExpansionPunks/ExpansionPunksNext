/**
 * Turns whatever a wallet, viem or the RPC threw into a small set of failures
 * the UI can explain. Raw error text never reaches the page: it carries RPC
 * URLs, ABI dumps and request bodies, and none of it tells a holder what to do.
 */

export type RevertReason =
  | "not-owner"
  | "not-approved"
  | "invalid-token"
  | "batch-too-large"
  | "rewards-not-ready"
  | "low-gas"
  | "not-migrated"
  | "already-claimed"
  | "invalid-proof"
  | "window-closed"
  | "nothing-pending"
  | "transfer-failed"
  | "cap-exceeded"
  | "latch-not-open"
  | "sweep-not-open"
  | "already-swept"
  | "not-initialized"
  | "zero-address"
  | "unknown";

export type TxFailure =
  | { kind: "rejected" }
  /** `preflight`: the simulation failed and nothing was sent. `mined`: the chain reverted it. */
  | { kind: "reverted"; reason: RevertReason; at: "preflight" | "mined" }
  | { kind: "insufficient-funds" }
  | { kind: "wrong-network" }
  | { kind: "rpc" }
  | { kind: "unknown" };

export type TxAction = "approve" | "migrate" | "claim" | "withdraw" | "latch" | "sweep";

const ERROR_NAMES: Record<string, RevertReason> = {
  BatchTooLarge: "batch-too-large",
  RewardsNotInitialized: "rewards-not-ready",
  InvalidRewards: "rewards-not-ready",
  InsufficientGasForRewardHook: "low-gas",
  NotMigrated: "not-migrated",
  AlreadyClaimed: "already-claimed",
  InvalidProof: "invalid-proof",
  WindowClosed: "window-closed",
  NothingPending: "nothing-pending",
  TransferFailed: "transfer-failed",
  ParticipationCapExceeded: "cap-exceeded",
  LatchNotOpen: "latch-not-open",
  SweepNotOpen: "sweep-not-open",
  AlreadySwept: "already-swept",
  NotInitialized: "not-initialized",
  ZeroAddress: "zero-address",
  ERC721InsufficientApproval: "not-approved",
  ERC721IncorrectOwner: "not-owner",
  ERC721NonexistentToken: "invalid-token",
};

// The legacy collection is OpenZeppelin 4.x, so its reverts are strings.
const REASON_PATTERNS: Array<[RegExp, RevertReason]> = [
  [/not owner of old token/i, "not-owner"],
  [/not owner nor approved|caller is not token owner or approved|not approved/i, "not-approved"],
  [/invalid token id|nonexistent token|invalid token/i, "invalid-token"],
  [/transfer from incorrect owner/i, "not-owner"],
];

type ErrorLike = {
  name?: unknown;
  code?: unknown;
  message?: unknown;
  shortMessage?: unknown;
  reason?: unknown;
  data?: unknown;
  cause?: unknown;
};

function chainOf(error: unknown): ErrorLike[] {
  const chain: ErrorLike[] = [];
  let current: unknown = error;
  while (current && typeof current === "object" && chain.length < 12) {
    chain.push(current as ErrorLike);
    current = (current as ErrorLike).cause;
  }
  return chain;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

function revertReason(link: ErrorLike): RevertReason {
  const data = link.data as { errorName?: unknown } | undefined;
  const errorName = text(data?.errorName);
  if (errorName && ERROR_NAMES[errorName]) return ERROR_NAMES[errorName];

  const reason = text(link.reason) || text(link.shortMessage) || text(link.message);
  for (const [pattern, mapped] of REASON_PATTERNS) {
    if (pattern.test(reason)) return mapped;
  }
  for (const [name, mapped] of Object.entries(ERROR_NAMES)) {
    if (reason.includes(name)) return mapped;
  }
  return "unknown";
}

/** Raised by our own receipt check when a mined transaction has status "reverted". */
export class MinedRevertError extends Error {
  override name = "MinedRevertError";
}

export function classifyTxError(error: unknown): TxFailure {
  const chain = chainOf(error);

  for (const link of chain) {
    const name = text(link.name);
    const message = `${text(link.shortMessage)} ${text(link.message)}`.toLowerCase();
    if (
      name === "UserRejectedRequestError" ||
      link.code === 4001 ||
      message.includes("user rejected") ||
      message.includes("user denied") ||
      message.includes("rejected the request")
    ) {
      return { kind: "rejected" };
    }
  }

  for (const link of chain) {
    const name = text(link.name);
    if (name === "MinedRevertError") return { kind: "reverted", reason: "unknown", at: "mined" };
    if (name === "ContractFunctionRevertedError") {
      return { kind: "reverted", reason: revertReason(link), at: "preflight" };
    }
    if (name === "InsufficientFundsError") return { kind: "insufficient-funds" };
    if (name === "ChainMismatchError" || name === "ChainNotConfiguredError") {
      return { kind: "wrong-network" };
    }
  }

  for (const link of chain) {
    const name = text(link.name);
    const message = text(link.message).toLowerCase();
    if (message.includes("insufficient funds")) return { kind: "insufficient-funds" };
    if (message.includes("execution reverted")) {
      return { kind: "reverted", reason: revertReason(link), at: "preflight" };
    }
    if (
      name === "HttpRequestError" ||
      name === "TimeoutError" ||
      name === "WebSocketRequestError" ||
      name === "WaitForTransactionReceiptTimeoutError" ||
      name === "LimitExceededRpcError" ||
      name === "ResourceUnavailableRpcError" ||
      message.includes("failed to fetch")
    ) {
      return { kind: "rpc" };
    }
  }

  return { kind: "unknown" };
}

const REJECTED: Record<TxAction, string> = {
  approve: "You cancelled the approval. Nothing changed.",
  migrate: "You cancelled. Nothing moved.",
  claim: "You cancelled the claim. Nothing changed.",
  withdraw: "You cancelled. The reward is still held for you.",
  latch: "You cancelled the claim. Nothing changed.",
  sweep: "You cancelled the sweep. Nothing changed.",
};

const REASON_COPY: Record<RevertReason, string> = {
  "not-owner": "At least one punk has left this wallet since you chose it. Choose again from the updated list.",
  "not-approved": "The migration contract isn't approved to move your legacy punks yet. Approve it, then try again.",
  "invalid-token": "One of these IDs isn't a legacy xPunk this wallet can migrate.",
  "batch-too-large": "One transaction can move at most 25 punks.",
  "rewards-not-ready": "The reward contract isn't funded yet, so migration is still closed.",
  "low-gas": "The gas limit was set too low for the reward payment. Try again and keep the wallet's own estimate.",
  "not-migrated": "Migrate at least one punk from this wallet first.",
  "already-claimed": "This wallet has already claimed it.",
  "invalid-proof": "The reward contract didn't accept this wallet's entry in the published list.",
  "window-closed": "The claim window has closed.",
  "nothing-pending": "There is no held reward for this wallet.",
  "transfer-failed": "The receiving address didn't accept ETH. Choose a different address.",
  "cap-exceeded": "The participation pool is fully paid out.",
  "latch-not-open": "The final share opens after the first 12 months.",
  "sweep-not-open": "The sweep opens after month 24.",
  "already-swept": "The remainder has already been swept.",
  "not-initialized": "The reward contract hasn't been funded yet.",
  "zero-address": "That address isn't valid.",
  unknown: "The contract refused it and didn't say why.",
};

/**
 * One or two plain sentences for a failure. `count` names the punks in a
 * migration batch, because a reverted batch moves none of them.
 */
export function describeTxFailure(
  action: TxAction,
  failure: TxFailure,
  context: { chainLabel: string; count?: number; sent?: boolean },
): string {
  switch (failure.kind) {
    case "rejected":
      return REJECTED[action];
    case "reverted": {
      const reason = REASON_COPY[failure.reason];
      if (action === "migrate") {
        const what =
          context.count === undefined || context.count === 1
            ? "this punk didn't move"
            : `none of these ${context.count} punks moved`;
        return failure.at === "preflight"
          ? `This migration would fail, so nothing was sent and ${what}. ${reason}`
          : `The transaction failed, so ${what}. A batch moves completely or not at all. ${reason}`;
      }
      return failure.at === "preflight"
        ? `This would fail, so nothing was sent. ${reason}`
        : `The transaction failed. ${reason}`;
    }
    case "insufficient-funds":
      return "This wallet doesn't have enough ETH to pay the gas. Nothing was sent.";
    case "wrong-network":
      return `Your wallet is on a different network. Switch to ${context.chainLabel} and try again.`;
    case "rpc":
      return context.sent
        ? `We lost contact with ${context.chainLabel} while waiting. The transaction may still confirm. Check it on the block explorer.`
        : `${context.chainLabel} didn't respond, so nothing was sent. Try again.`;
    case "unknown":
      return context.sent
        ? "Something went wrong while waiting for the transaction. Check it on the block explorer."
        : "Your wallet returned an error it didn't explain. If it sent anything, it will show on the block explorer.";
  }
}
