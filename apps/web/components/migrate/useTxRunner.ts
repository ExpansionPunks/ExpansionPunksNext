"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Hash } from "viem";
import { usePublicClient } from "wagmi";
import { refreshChainState } from "@/lib/read-policy";
import { stageConfig } from "@/lib/stage";
import { classifyTxError, MinedRevertError, type TxFailure } from "@/lib/tx-errors";

export type TxRun =
  | { status: "idle" }
  | { status: "signing" }
  | { status: "pending"; hash: Hash }
  | { status: "confirmed"; hash: Hash }
  | { status: "failed"; failure: TxFailure; hash?: Hash };

/**
 * One wallet action at a time: sign, wait for the receipt, refresh reads.
 * The single-transaction actions (claims, withdrawals, the latch, the sweep)
 * share it. Migration has its own state machine because it spans two
 * transactions and survives reloads.
 */
export function useTxRunner(onConfirmed?: () => void) {
  const publicClient = usePublicClient({ chainId: stageConfig.chainId });
  const queryClient = useQueryClient();
  const [run, setRun] = useState<TxRun>({ status: "idle" });

  async function start(send: () => Promise<Hash>) {
    if (!publicClient) return;
    setRun({ status: "signing" });
    let hash: Hash | undefined;
    try {
      hash = await send();
      setRun({ status: "pending", hash });
      const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 0 });
      if (receipt.status === "reverted") throw new MinedRevertError("Transaction reverted.");
      setRun({ status: "confirmed", hash: receipt.transactionHash });
      await refreshChainState(queryClient);
      onConfirmed?.();
    } catch (error) {
      setRun({ status: "failed", failure: classifyTxError(error), hash });
    }
  }

  return {
    run,
    busy: run.status === "signing" || run.status === "pending",
    start,
    reset: () => setRun({ status: "idle" }),
  };
}
