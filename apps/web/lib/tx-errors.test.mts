import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ContractFunctionExecutionError,
  ContractFunctionRevertedError,
  encodeErrorResult,
  HttpRequestError,
  InsufficientFundsError,
  TransactionExecutionError,
  UserRejectedRequestError,
  type Abi,
} from "viem";
import { classifyTxError, describeTxFailure, MinedRevertError } from "./tx-errors.ts";

const tokenErrors = [
  { type: "error", name: "BatchTooLarge", inputs: [] },
  { type: "error", name: "RewardsNotInitialized", inputs: [] },
  { type: "error", name: "InsufficientGasForRewardHook", inputs: [] },
] as const satisfies Abi;

function reverted(abi: Abi, data: `0x${string}` | undefined, message?: string) {
  const cause = new ContractFunctionRevertedError({ abi, data, functionName: "migrateBatch", message });
  return new ContractFunctionExecutionError(cause, { abi, functionName: "migrateBatch", args: [[10001n]] });
}

test("a wallet rejection is recognised through viem's wrapping", () => {
  const error = new TransactionExecutionError(new UserRejectedRequestError(new Error("User rejected the request.")), {});
  assert.deepEqual(classifyTxError(error), { kind: "rejected" });
});

test("an EIP-1193 4001 from a wallet with no viem wrapping is a rejection", () => {
  assert.deepEqual(classifyTxError({ code: 4001, message: "denied" }), { kind: "rejected" });
});

test("a custom contract error is mapped by name", () => {
  const data = encodeErrorResult({ abi: tokenErrors, errorName: "RewardsNotInitialized" });
  assert.deepEqual(classifyTxError(reverted(tokenErrors, data)), {
    kind: "reverted",
    reason: "rewards-not-ready",
    at: "preflight",
  });
});

test("the legacy contract's string revert for a punk that left the wallet is not-owner", () => {
  const data = encodeErrorResult({
    abi: [{ type: "error", name: "Error", inputs: [{ type: "string" }] }],
    errorName: "Error",
    args: ["Not owner of old token"],
  });
  const failure = classifyTxError(reverted(tokenErrors, data));
  assert.deepEqual(failure, { kind: "reverted", reason: "not-owner", at: "preflight" });
});

test("a mined revert is distinguished from a failed simulation", () => {
  assert.deepEqual(classifyTxError(new MinedRevertError("reverted")), {
    kind: "reverted",
    reason: "unknown",
    at: "mined",
  });
});

test("not enough ETH for gas is its own failure", () => {
  const error = new TransactionExecutionError(new InsufficientFundsError({ cause: new Error("x") }), {});
  assert.deepEqual(classifyTxError(error), { kind: "insufficient-funds" });
});

test("an RPC transport failure is rpc, not unknown", () => {
  const error = new HttpRequestError({ url: "https://rpc.example/secret-key", status: 503 });
  assert.deepEqual(classifyTxError(error), { kind: "rpc" });
});

test("anything else is unknown", () => {
  assert.deepEqual(classifyTxError(new Error("something odd")), { kind: "unknown" });
  assert.deepEqual(classifyTxError("a string"), { kind: "unknown" });
});

test("no failure message leaks the RPC URL or raw error text", () => {
  const error = new HttpRequestError({ url: "https://rpc.example/secret-key", status: 503 });
  const message = describeTxFailure("migrate", classifyTxError(error), { chainLabel: "Ethereum", count: 3 });
  assert.ok(!message.includes("secret-key"));
  assert.ok(!message.includes("HTTP"));
});

test("a reverted batch says that none of its punks moved", () => {
  const message = describeTxFailure(
    "migrate",
    { kind: "reverted", reason: "not-owner", at: "mined" },
    { chainLabel: "Ethereum", count: 3 },
  );
  assert.match(message, /none of these 3 punks moved/);
});
