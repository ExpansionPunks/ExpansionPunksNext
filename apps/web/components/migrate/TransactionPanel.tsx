"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/Button";
import { PunkImage, type PunkScale } from "@/components/ui/PunkImage";
import { explorerTxUrl, TxNotice } from "@/components/migrate/TxNotice";
import { punkCount, shortAddress } from "@/lib/display-format";
import type { FlowState } from "@/lib/migration-flow";
import { describeTxFailure, type RevertReason, type TxFailure } from "@/lib/tx-errors";

type TransactionState = Extract<FlowState, { step: "approve" } | { step: "migrate" }>;

type TransactionPanelProps = {
  state: TransactionState;
  /** True when this flow needed an approval, so the migration is confirmation 2 of 2. */
  twoConfirmations: boolean;
  chainLabel: string;
  canSign: boolean;
  resumedFrom: string | null;
  onRetryApproval: () => void;
  onSendMigration: () => void;
  onBack: () => void;
  onStopWaiting: () => void;
};

const SLOW_AFTER_SECONDS = 90;

/** Reverts that sending the same batch again cannot fix. */
const DEAD_ENDS: ReadonlySet<RevertReason> = new Set([
  "not-owner",
  "invalid-token",
  "batch-too-large",
  "rewards-not-ready",
]);
const retryable = (failure: TxFailure) => !(failure.kind === "reverted" && DEAD_ENDS.has(failure.reason));

/** Counts elapsed seconds while a specific pending tx hash is active. */
function usePendingSeconds(hash: string | null) {
  const [tick, setTick] = useState<{ hash: string; seconds: number } | null>(null);
  useEffect(() => {
    if (!hash) return;
    const startedAt = Date.now();
    const id = setInterval(() => {
      setTick({ hash, seconds: Math.max(1, Math.floor((Date.now() - startedAt) / 1000)) });
    }, 1000);
    return () => clearInterval(id);
  }, [hash]);
  return hash !== null && tick?.hash === hash ? tick.seconds : 0;
}

function txStageScale(count: number): PunkScale {
  if (count === 1) return 5;
  if (count <= 4) return 3;
  return 2;
}

/** Step 3: signing and live onchain inscribing ceremony. */
export function TransactionPanel({
  state,
  twoConfirmations,
  chainLabel,
  canSign,
  resumedFrom,
  onRetryApproval,
  onSendMigration,
  onBack,
  onStopWaiting,
}: TransactionPanelProps) {
  const { tx, batch } = state;
  const count = batch.length;
  const pendingHash = tx.status === "pending" ? tx.hash : null;
  const elapsed = usePendingSeconds(pendingHash);
  const slow = elapsed >= SLOW_AFTER_SECONDS;
  const approving = state.step === "approve";
  const scale = txStageScale(count);

  const heading = (() => {
    if (tx.status === "failed") {
      return approving ? "Approval didn't go through" : "Migration didn't go through";
    }
    if (tx.status === "ready") {
      return "Approval confirmed";
    }
    if (approving) {
      return tx.status === "signing" ? "Approve migration in your wallet" : "Confirming approval…";
    }
    return tx.status === "signing"
      ? `Confirm migration in your wallet`
      : count === 1
        ? `Inscribing #${batch[0].toString()} onchain…`
        : `Inscribing ${punkCount(count)} onchain…`;
  })();

  return (
    <div
      className="migrate-panel migrate-panel-enter"
      data-testid={`${state.step}-panel`}
      data-tx={tx.status}
    >
      {twoConfirmations ? (
        <div className="migrate-substeps" aria-label="Wallet confirmations">
          <span
            className="migrate-substep"
            data-state={approving ? "active" : "done"}
          >
            <span className="num">{approving ? "1" : "✓"}</span> Approve once
          </span>
          <span className="migrate-substep-sep" aria-hidden="true">
            →
          </span>
          <span
            className="migrate-substep"
            data-state={approving ? "upcoming" : "active"}
          >
            <span className="num">2</span> Migrate {punkCount(count)}
          </span>
        </div>
      ) : null}

      <div className="migrate-panel-head">
        <h2>{heading}</h2>
        {approving && tx.status === "signing" ? (
          <p className="secondary">
            One-time approval lets the migration contract swap your legacy xPunks when you ask it to.
          </p>
        ) : null}
        {!approving && tx.status === "signing" ? (
          <p className="secondary">Check your wallet to confirm the migration transaction.</p>
        ) : null}
      </div>

      <div className="migrate-ceremony" data-phase={tx.status}>
        <ul className="migrate-ceremony-grid" aria-label="Punks in this transaction">
          {batch.map((id, index) => (
            <li
              key={id.toString()}
              className="migrate-ceremony-tile"
              style={{ "--stagger": `${Math.min(index, 12) * 80}ms` } as CSSProperties}
            >
              <div className="migrate-ceremony-frame">
                <PunkImage tokenId={Number(id)} scale={scale} alt={`#${id}`} />
                {tx.status === "pending" ? <span className="migrate-scanline" aria-hidden="true" /> : null}
              </div>
              <span className="num migrate-stage-id">#{id.toString()}</span>
            </li>
          ))}
        </ul>

        {tx.status === "signing" ? (
          <div className="migrate-ceremony-status" role="status" data-testid="tx-notice">
            <span className="migrate-pulse-pip" aria-hidden="true" />
            <span>Waiting for your wallet signature…</span>
          </div>
        ) : null}

        {tx.status === "pending" ? (
          <div className="migrate-ceremony-status" role="status" data-testid="tx-notice">
            <span className="migrate-pixel-loader" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>
              {approving
                ? "Waiting for Ethereum confirmation"
                : `Writing to ${chainLabel}`}
              {elapsed > 0 ? <span className="num secondary"> · {elapsed}s</span> : null}
              {tx.resumed ? <span className="secondary"> · Resumed</span> : null}
            </span>
            <a
              className="migrate-ceremony-link"
              href={explorerTxUrl(tx.hash)}
              rel="noreferrer"
              target="_blank"
            >
              Etherscan ↗
            </a>
          </div>
        ) : null}
      </div>

      {resumedFrom ? (
        <p className="migrate-note">
          Sent from <span className="mono">{shortAddress(resumedFrom)}</span> rather than the currently connected
          wallet.
        </p>
      ) : null}

      {tx.status === "pending" && slow ? (
        <div className="migrate-slow">
          <p>
            Taking longer than usual — low gas prices can keep a transaction queued. You can safely close this tab; the
            page will resume tracking when you return.
          </p>
          <Button onClick={onStopWaiting}>Stop waiting</Button>
        </div>
      ) : null}

      {tx.status === "failed" ? (
        <>
          <TxNotice tone="error" hash={tx.hash}>
            {describeTxFailure(approving ? "approve" : "migrate", tx.failure, {
              chainLabel,
              count,
              sent: tx.hash !== undefined,
            })}
          </TxNotice>
          {!retryable(tx.failure) ? (
            <div className="migrate-actions">
              <Button variant="primary" onClick={onBack}>
                Edit selection
              </Button>
            </div>
          ) : approving ? (
            <div className="migrate-actions">
              <Button variant="primary" disabled={!canSign} onClick={onRetryApproval}>
                Try approval again
              </Button>
              <Button onClick={onBack}>Edit selection</Button>
            </div>
          ) : (
            <MigrateButton count={count} canSign={canSign} onSend={onSendMigration} onBack={onBack} retry />
          )}
        </>
      ) : null}

      {tx.status === "ready" ? (
        <>
          <p className="secondary">Your approval is onchain. One last confirmation moves your punks.</p>
          <MigrateButton count={count} canSign={canSign} onSend={onSendMigration} onBack={onBack} />
        </>
      ) : null}

      {!canSign && (tx.status === "failed" || tx.status === "ready") ? (
        <p className="secondary small">Reconnect the wallet holding these punks to continue.</p>
      ) : null}
    </div>
  );
}

function MigrateButton({
  count,
  canSign,
  onSend,
  onBack,
  retry = false,
}: {
  count: number;
  canSign: boolean;
  onSend: () => void;
  onBack: () => void;
  retry?: boolean;
}) {
  return (
    <div className="migrate-actions">
      <Button
        variant="primary"
        className="migrate-cta"
        disabled={!canSign}
        onClick={onSend}
        data-testid="send-migration"
      >
        {retry ? `Try again: migrate ${punkCount(count)}` : `Migrate ${punkCount(count)}`}
        <span className="migrate-cta-arrow" aria-hidden="true">→</span>
      </Button>
      <Button onClick={onBack}>Edit selection</Button>
    </div>
  );
}
