"use client";

import { useSyncExternalStore } from "react";
import { ChoosePanel } from "@/components/migrate/ChoosePanel";
import { ConnectPanel } from "@/components/migrate/ConnectPanel";
import { DonePanel } from "@/components/migrate/DonePanel";
import { ReviewPanel } from "@/components/migrate/ReviewPanel";
import { StepIndicator } from "@/components/migrate/StepIndicator";
import { TransactionPanel } from "@/components/migrate/TransactionPanel";
import { useMigrationFlow } from "@/components/migrate/useMigrationFlow";
import { useViewerWallet } from "@/components/wallet/useViewerWallet";
import { WalletLine } from "@/components/wallet/WalletLine";
import { effectiveSelection, stepMarks, visibleStep } from "@/lib/migration-flow";

/**
 * The migration app. Keyed by the viewing address: a different wallet starts a
 * fresh flow, and a transaction already in flight is picked up again from storage.
 */
export function MigrationFlow({ shareOrigin }: { shareOrigin: string }) {
  const { address } = useViewerWallet();
  const inBrowser = useSyncExternalStore(subscribeNever, () => true, () => false);
  if (!inBrowser) return <p className="secondary">Loading…</p>;
  return <Flow key={address ?? "no-wallet"} shareOrigin={shareOrigin} />;
}

const subscribeNever = () => () => {};

function Flow({ shareOrigin }: { shareOrigin: string }) {
  const flow = useMigrationFlow();
  const { state, environment, holdings } = flow;
  const ready = environment.kind === "ready";
  const step = visibleStep(state, ready);
  const marks = stepMarks(state, ready, flow.approved);

  return (
    <section className="migrate-flow" aria-label="Migrate your punks" data-flow-step={step} data-testid="migrate-flow">
      <StepIndicator marks={marks} />
      <WalletLine />

      {step === "connect" && environment.kind !== "ready" ? (
        <ConnectPanel
          environment={environment}
          chainLabel={flow.chainLabel}
          switching={flow.switchingNetwork}
          onSwitch={flow.switchNetwork}
          onRetry={flow.retryReads}
        />
      ) : null}

      {state.step === "choose" && holdings ? (
        <ChoosePanel
          holdings={holdings}
          selection={effectiveSelection(state.picked, holdings.legacy)}
          terms={flow.terms}
          onToggle={flow.toggle}
          onSelectFirst={flow.selectFirst}
          onClear={flow.clear}
          onReview={flow.review}
        />
      ) : null}

      {state.step === "review" ? (
        <>
          {environment.kind !== "ready" ? (
            <ConnectPanel
              environment={environment}
              chainLabel={flow.chainLabel}
              switching={flow.switchingNetwork}
              onSwitch={flow.switchNetwork}
              onRetry={flow.retryReads}
            />
          ) : null}
          <ReviewPanel
            batch={state.batch}
            remainingAfter={holdings ? Math.max(0, holdings.legacy.length - state.batch.length) : 0}
            approved={flow.approved}
            terms={flow.terms}
            chainLabel={flow.chainLabel}
            tokenAddress={flow.tokenAddress}
            canSign={flow.canSign}
            onConfirm={() => void flow.confirm()}
            onBack={flow.back}
          />
        </>
      ) : null}

      {state.step === "approve" || state.step === "migrate" ? (
        <TransactionPanel
          state={state}
          twoConfirmations={state.step === "approve" || state.approvedHere}
          chainLabel={flow.chainLabel}
          canSign={flow.canSign}
          resumedFrom={flow.resumedFrom}
          onRetryApproval={() => void flow.retryApproval()}
          onSendMigration={() => void flow.sendMigration()}
          onBack={flow.back}
          onStopWaiting={flow.stopWaiting}
        />
      ) : null}

      {state.step === "done" ? (
        <DonePanel
          shareOrigin={shareOrigin}
          outcome={state.outcome}
          owner={holdings?.owner ?? null}
          remainingLegacy={
            holdings ? holdings.legacy.filter((id) => !state.outcome.migrated.includes(id)).length : null
          }
          rewardEnds={flow.terms.kind === "paid" || flow.terms.kind === "closed" ? flow.terms.rewardEnds : null}
          onNextBatch={flow.nextBatch}
        />
      ) : null}
    </section>
  );
}
