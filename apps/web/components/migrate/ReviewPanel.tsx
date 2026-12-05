"use client";

import { useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/Button";
import { PunkImage, type PunkScale } from "@/components/ui/PunkImage";
import { explorerAddressUrl } from "@/components/migrate/TxNotice";
import type { RewardTerms } from "@/components/migrate/useMigrationFlow";
import { exactEth, formatDate, formatEth, punkCount, shortAddress } from "@/lib/display-format";
import type { Batch } from "@/lib/migration-flow";

type ReviewPanelProps = {
  batch: Batch;
  remainingAfter: number;
  approved: boolean;
  terms: RewardTerms;
  chainLabel: string;
  tokenAddress: string | undefined;
  canSign: boolean;
  onConfirm: () => void;
  onBack: () => void;
};

export const IRREVERSIBLE_SENTENCE =
  "Permanent swap — your legacy punks are burned as the onchain originals mint in the same transaction.";

export function rewardLine(terms: RewardTerms, count: number) {
  switch (terms.kind) {
    case "paid": {
      const total = terms.basePerPunkWei * BigInt(count);
      return (
        <span className="num" title={exactEth(total)}>
          +{formatEth(total)} ETH
        </span>
      );
    }
    case "closed":
      return <span className="secondary">Reward window closed {formatDate(terms.rewardEnds)}</span>;
    case "loading":
      return <span className="secondary">Checking reward…</span>;
    case "unavailable":
      return <span className="secondary">Reward unavailable</span>;
  }
}

function stageScale(count: number): PunkScale {
  if (count === 1) return 6;
  if (count <= 4) return 4;
  if (count <= 12) return 3;
  return 2;
}

/** Step 2: visual confirmation stage — what moves, what you get, one clear action. */
export function ReviewPanel({
  batch,
  remainingAfter,
  approved,
  terms,
  chainLabel,
  tokenAddress,
  canSign,
  onConfirm,
  onBack,
}: ReviewPanelProps) {
  const count = batch.length;
  const scale = stageScale(count);
  const [copied, setCopied] = useState(false);

  const heading = count === 1 ? `Move #${batch[0].toString()} onchain` : `Move ${punkCount(count)} onchain`;
  const totalRewardWei = terms.kind === "paid" ? terms.basePerPunkWei * BigInt(count) : null;

  return (
    <div className="migrate-panel migrate-panel-enter" data-testid="review-panel">
      <div className="migrate-panel-head">
        <h2>{heading}</h2>
        <p className="secondary">
          {approved ? "One wallet confirmation." : "Two wallet prompts: approve once, then migrate."}
        </p>
      </div>

      <div className="migrate-stage" data-count={count === 1 ? "single" : count <= 4 ? "few" : "many"}>
        <ul className="migrate-stage-grid" aria-label="Punks in this migration">
          {batch.map((id, index) => (
            <li
              key={id.toString()}
              className="migrate-stage-card"
              style={{ "--stagger": `${Math.min(index, 12) * 45}ms` } as CSSProperties}
            >
              <PunkImage tokenId={Number(id)} scale={scale} alt={`ExpansionPunk #${id}`} />
              <span className="num migrate-stage-id">#{id.toString()}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="migrate-exchange" aria-label="Migration summary">
        <div className="migrate-exchange-col">
          <span className="migrate-exchange-kicker">You retire</span>
          <strong className="num">{punkCount(count)}</strong>
          <span className="secondary small">Legacy ERC-721, permanently burned</span>
        </div>

        <span className="migrate-exchange-arrow" aria-hidden="true">
          →
        </span>

        <div className="migrate-exchange-col">
          <span className="migrate-exchange-kicker">You receive</span>
          <strong className="num">
            {count === 1 ? `#${batch[0].toString()} onchain` : `${punkCount(count)} onchain`}
          </strong>
          <span className="secondary small">Same {count === 1 ? "ID" : "IDs"}, artwork stored on Ethereum</span>
          {terms.kind !== "unavailable" ? (
            <span className="migrate-reward-pill" data-testid="review-reward" data-paid={totalRewardWei !== null}>
              {totalRewardWei !== null ? (
                <>
                  <span className="migrate-reward-pip" aria-hidden="true" />
                  <span className="num" title={exactEth(totalRewardWei)}>
                    +{formatEth(totalRewardWei)} ETH
                  </span>{" "}
                  <span className="secondary">base reward in this tx</span>
                </>
              ) : (
                rewardLine(terms, count)
              )}
            </span>
          ) : null}
        </div>
      </div>

      <p className="migrate-honesty">{IRREVERSIBLE_SENTENCE}</p>

      <div className="migrate-actions">
        <Button
          variant="primary"
          className="migrate-cta"
          disabled={!canSign}
          onClick={onConfirm}
          data-testid="confirm-migration"
        >
          {approved ? `Migrate ${punkCount(count)}` : `Approve & migrate ${punkCount(count)}`}
          <span className="migrate-cta-arrow" aria-hidden="true">→</span>
        </Button>
        <Button onClick={onBack}>Edit selection</Button>
      </div>

      {remainingAfter > 0 ? (
        <p className="secondary small">
          {punkCount(remainingAfter)} {remainingAfter === 1 ? "stays" : "stay"} in this wallet to migrate next.
        </p>
      ) : null}

      {tokenAddress ? (
        <details className="migrate-details">
          <summary>Contract details</summary>
          <dl className="migrate-details-list">
            <div>
              <dt>Onchain contract</dt>
              <dd>
                <span className="mono migrate-address" title={tokenAddress}>
                  {shortAddress(tokenAddress)}
                </span>
                <span className="inline-actions">
                  <Button
                    variant="text"
                    onClick={() => {
                      void navigator.clipboard?.writeText(tokenAddress).then(() => setCopied(true));
                    }}
                  >
                    {copied ? "Copied" : "Copy full address"}
                  </Button>
                  <a href={explorerAddressUrl(tokenAddress)} rel="noreferrer" target="_blank">
                    Etherscan ↗
                  </a>
                </span>
              </dd>
            </div>
            <div>
              <dt>Network</dt>
              <dd>{chainLabel}</dd>
            </div>
          </dl>
        </details>
      ) : null}
    </div>
  );
}
