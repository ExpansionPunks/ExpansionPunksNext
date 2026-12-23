"use client";

import { useEffect, useReducer, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Address, Hash } from "viem";
import { usePublicClient, useSwitchChain } from "wagmi";
import { useMigrationSigner } from "@/components/migrate/useMigrationSigner";
import { usePunkInventory } from "@/components/wallet/usePunkInventory";
import { useViewerWallet } from "@/components/wallet/useViewerWallet";
import { useRewardsStatus } from "@/hooks/useRewardsStatus";
import {
  flowReducer,
  initialFlow,
  parsePendingRecord,
  pendingRecordKey,
  pendingRecordOf,
  serializePendingRecord,
  type Batch,
  type FlowState,
} from "@/lib/migration-flow";
import { activeMigrationContracts, legacyMigrationAbi } from "@/lib/migration-contracts";
import { readMigrationReceipt } from "@/lib/migration-receipt";
import { CHAIN_STATE, readPolicy, refreshChainState } from "@/lib/read-policy";
import { classifyTxError, MinedRevertError } from "@/lib/tx-errors";

/** Why the flow cannot start yet, or `ready`. Shown on the Connect step. */
export type FlowEnvironment =
  | { kind: "unfunded" }
  | { kind: "disconnected" }
  | { kind: "wrong-network"; walletNetwork: string | null }
  | { kind: "loading" }
  | { kind: "read-failed" }
  | { kind: "ready" };

export type WalletType = "account" | "contract";

/** What the base reward is for a migration sent now. */
export type RewardTerms =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "paid"; basePerPunkWei: bigint; rewardEnds: number }
  | { kind: "closed"; rewardEnds: number };

export type Holdings = {
  owner: Address;
  legacy: bigint[];
  onchain: bigint[];
  approved: boolean;
  walletType: WalletType;
};

const { chainId, chainLabel } = activeMigrationContracts;
const storageKey = pendingRecordKey(chainId);

function readStoredRecord() {
  try {
    return parsePendingRecord(window.localStorage.getItem(storageKey), Date.now());
  } catch {
    return null;
  }
}

function writeStoredRecord(value: string | null) {
  try {
    if (value) window.localStorage.setItem(storageKey, value);
    else window.localStorage.removeItem(storageKey);
  } catch {
    // Private browsing can refuse storage; the flow still works without resume.
  }
}

export function useMigrationFlow() {
  const viewer = useViewerWallet();
  const { switchChain, isPending: switchingNetwork } = useSwitchChain();
  const publicClient = usePublicClient({ chainId });
  const queryClient = useQueryClient();
  const rewards = useRewardsStatus();
  const legacy = usePunkInventory("legacy");
  const onchain = usePunkInventory("current");

  const devSigner = viewer.isReadOnlyViewer && process.env.NODE_ENV === "development";
  const owner = viewer.address;
  const signer = useMigrationSigner(owner, devSigner);

  // A transaction sent before a reload is picked up here. This hook only runs in
  // the browser (MigrationFlow renders nothing on the server), so storage is readable.
  const [stored] = useState(readStoredRecord);
  const [state, dispatch] = useReducer(flowReducer, stored, (record) =>
    record ? flowReducer(initialFlow, { type: "resume", record }) : initialFlow,
  );
  // Who sent the transaction being tracked; a resumed one may predate this wallet.
  const [sender, setSender] = useState<Address | undefined>(() => stored?.owner as Address | undefined);

  const approval = useQuery({
    queryKey: [CHAIN_STATE, "migration", "approval", chainId, owner],
    enabled: Boolean(owner && publicClient && activeMigrationContracts.legacy && activeMigrationContracts.current),
    ...readPolicy.wallet,
    queryFn: () =>
      publicClient!.readContract({
        address: activeMigrationContracts.legacy!,
        abi: legacyMigrationAbi,
        functionName: "isApprovedForAll",
        args: [owner!, activeMigrationContracts.current!],
      }),
  });

  const walletType = useQuery({
    queryKey: [CHAIN_STATE, "wallet-type", chainId, owner],
    enabled: Boolean(owner && publicClient),
    staleTime: Infinity,
    queryFn: async (): Promise<WalletType> => {
      const code = await publicClient!.getCode({ address: owner! });
      // An EIP-7702 delegation (0xef0100...) still signs like an ordinary account.
      return code && code !== "0x" && !code.startsWith("0xef0100") ? "contract" : "account";
    },
  });

  const environment: FlowEnvironment = (() => {
    if (rewards.phase === "not-started") return { kind: "unfunded" };
    if (!owner || (!viewer.isConnected && !devSigner)) return { kind: "disconnected" };
    if (!devSigner && viewer.chainId !== chainId) {
      return { kind: "wrong-network", walletNetwork: viewer.chain?.name ?? null };
    }
    if (legacy.isError || onchain.isError || approval.isError || rewards.error) return { kind: "read-failed" };
    if (legacy.isLoading || onchain.isLoading || approval.isLoading || !rewards.ready) return { kind: "loading" };
    if (rewards.phase === null) return { kind: "read-failed" };
    return { kind: "ready" };
  })();

  const holdings: Holdings | null =
    owner && environment.kind === "ready"
      ? {
          owner,
          legacy: legacy.tokenIds,
          onchain: onchain.tokenIds,
          approved: approval.data === true,
          walletType: walletType.data ?? "account",
        }
      : null;

  const terms: RewardTerms = (() => {
    if (!activeMigrationContracts.rewards || rewards.error) return { kind: "unavailable" };
    if (!rewards.ready || rewards.rewardEnds === null) return { kind: "loading" };
    if (rewards.phase === "reward" && rewards.basePerPunk !== null) {
      return { kind: "paid", basePerPunkWei: rewards.basePerPunk, rewardEnds: rewards.rewardEnds };
    }
    return { kind: "closed", rewardEnds: rewards.rewardEnds };
  })();

  async function waitForReceipt(hash: Hash) {
    let cancelledInWallet = false;
    const receipt = await publicClient!.waitForTransactionReceipt({
      hash,
      timeout: 0,
      onReplaced: (replacement) => {
        if (replacement.reason === "cancelled") cancelledInWallet = true;
        else dispatch({ type: "replaced", hash: replacement.transaction.hash });
      },
    });
    // A wallet "cancel" mines a replacement that does nothing, which is a rejection.
    if (cancelledInWallet) throw Object.assign(new Error("Cancelled in the wallet."), { code: 4001 });
    if (receipt.status === "reverted") throw new MinedRevertError("Transaction reverted.");
    return receipt;
  }

  async function confirmApproval(hash: Hash) {
    await waitForReceipt(hash);
    await queryClient.invalidateQueries({ queryKey: [CHAIN_STATE, "migration", "approval"] });
    dispatch({ type: "approval-confirmed" });
  }

  async function confirmMigration(hash: Hash, migrator: Address) {
    const receipt = await waitForReceipt(hash);
    const outcome = readMigrationReceipt(receipt, {
      token: activeMigrationContracts.current!,
      rewards: activeMigrationContracts.rewards,
      migrator,
    });
    dispatch({ type: "migration-confirmed", outcome });
    void refreshChainState(queryClient);
  }

  async function approve(): Promise<boolean> {
    if (!signer || !owner) return false;
    setSender(owner);
    dispatch({ type: "sign", action: "approve" });
    try {
      const hash = await signer.approve();
      dispatch({ type: "sent", hash });
      await confirmApproval(hash);
      return true;
    } catch (error) {
      dispatch({ type: "failed", failure: classifyTxError(error) });
      return false;
    }
  }

  async function migrate(batch: Batch) {
    if (!signer || !owner) return;
    setSender(owner);
    dispatch({ type: "sign", action: "migrate" });
    try {
      const hash = await signer.migrate(batch);
      dispatch({ type: "sent", hash });
      await confirmMigration(hash, owner);
    } catch (error) {
      const failure = classifyTxError(error);
      dispatch({ type: "failed", failure });
      // A revert usually means the holdings changed under the selection; reread them.
      if (failure.kind === "reverted") void queryClient.invalidateQueries({ queryKey: [CHAIN_STATE, "owned"] });
    }
  }

  const pendingHash =
    (state.step === "approve" || state.step === "migrate") && state.tx.status === "pending" ? state.tx.hash : null;
  const resumed =
    (state.step === "approve" || state.step === "migrate") && state.tx.status === "pending" && state.tx.resumed;

  // Store the pending transaction once per hash, and drop it once nothing is pending.
  useEffect(() => {
    const record = sender ? pendingRecordOf(state, sender, Date.now()) : null;
    writeStoredRecord(record ? serializePendingRecord(record) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingHash]);

  const resumedStep = state.step;
  useEffect(() => {
    if (!resumed || !pendingHash || !publicClient) return;
    let cancelled = false;
    const migrator = sender;
    if (!migrator) return;
    const run = resumedStep === "approve" ? confirmApproval(pendingHash) : confirmMigration(pendingHash, migrator);
    run.catch((error: unknown) => {
      if (!cancelled) dispatch({ type: "failed", failure: classifyTxError(error) });
    });
    return () => {
      cancelled = true;
    };
    // Track each resumed hash once; the handlers read fresh values when they resolve.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumed, pendingHash, publicClient, sender]);

  const approved = approval.data === true;

  return {
    state,
    environment,
    holdings,
    terms,
    chainLabel,
    explorerBaseUrl: activeMigrationContracts.explorerBaseUrl,
    tokenAddress: activeMigrationContracts.current,
    /** The address that sent a resumed transaction, when it is not the connected one. */
    resumedFrom:
      sender && owner && sender.toLowerCase() !== owner.toLowerCase() ? sender
        : null,
    approved,
    canSign: signer !== null && environment.kind === "ready",
    switchingNetwork,
    switchNetwork: () => switchChain({ chainId }),
    retryReads: () => void refreshChainState(queryClient),
    toggle: (id: bigint) => dispatch({ type: "toggle", id, eligible: legacy.tokenIds }),
    selectFirst: () => dispatch({ type: "select-first", eligible: legacy.tokenIds }),
    clear: () => dispatch({ type: "clear" }),
    review: () => dispatch({ type: "review", eligible: legacy.tokenIds }),
    back: () => dispatch({ type: "back" }),
    stopWaiting: () => dispatch({ type: "stop-waiting" }),
    nextBatch: () => dispatch({ type: "next-batch" }),
    /** From review: approve if needed, then migrate, as one deliberate action. */
    confirm: async () => {
      if (state.step !== "review") return;
      const batch = state.batch;
      if (!approved && !(await approve())) return;
      await migrate(batch);
    },
    retryApproval: async () => {
      if (state.step !== "approve") return;
      const batch = state.batch;
      if (await approve()) await migrate(batch);
    },
    sendMigration: () => (state.step === "migrate" ? migrate(state.batch) : undefined),
  };
}

export type MigrationFlowModel = ReturnType<typeof useMigrationFlow>;
export type { FlowState };
