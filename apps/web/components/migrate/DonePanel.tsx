"use client";

import type { Address } from "viem";
import { Button, ButtonLink } from "@/components/ui/Button";
import type { PunkScale } from "@/components/ui/PunkImage";
import { PunkReveal } from "@/components/migrate/PunkReveal";
import { explorerTxUrl } from "@/components/migrate/TxNotice";
import { WithdrawPending } from "@/components/migrate/WithdrawPending";
import { exactEth, formatCount, formatDate, formatEth, punkCount, shortAddress } from "@/lib/display-format";
import type { MigrationOutcome, RewardOutcome } from "@/lib/migration-receipt";

type DonePanelProps = {
  outcome: MigrationOutcome;
  owner: Address | null;
  remainingLegacy: number | null;
  rewardEnds: number | null;
  onNextBatch: () => void;
};

/** Plates shrink as the batch grows, always in whole multiples of 24 px. */
function revealScale(count: number): PunkScale {
  if (count === 1) return 10;
  if (count <= 4) return 5;
  return 3;
}

function RewardBanner({ reward, rewardEnds }: { reward: RewardOutcome; rewardEnds: number | null }) {
  switch (reward.kind) {
    case "paid":
      return (
        <div className="migrate-reward-banner" data-tone="paid" data-testid="done-reward">
          <span className="migrate-reward-pip" aria-hidden="true" />
          <div>
            <strong className="num" title={exactEth(reward.amountWei)}>
              +{formatEth(reward.amountWei)} ETH
            </strong>{" "}
            <span>sent to your wallet in this transaction.</span>
            <p className="secondary small">
              Earned a participation reward too? It&apos;s now unlocked under{" "}
              <a href="#rewards">Your rewards ↓</a>
            </p>
          </div>
        </div>
      );
    case "pending":
      return (
        <div className="migrate-reward-banner" data-tone="pending" data-testid="done-reward">
          <span className="migrate-reward-pip" aria-hidden="true" />
          <div>
            <strong className="num" title={exactEth(reward.amountWei)}>
              {formatEth(reward.amountWei)} ETH held for withdrawal
            </strong>
            <p className="secondary small">
              This wallet couldn&apos;t receive ETH directly, so the reward contract is holding it safely below.
            </p>
          </div>
        </div>
      );
    case "late":
      return (
        <p className="secondary small" data-testid="done-reward">
          Base reward window closed{rewardEnds ? ` on ${formatDate(rewardEnds)}` : ""}.
        </p>
      );
    case "hook-failed":
      return (
        <p className="secondary small" data-testid="done-reward">
          Migration succeeded, but the reward contract didn&apos;t record this batch (no base reward paid).
        </p>
      );
    case "unrecorded":
      return (
        <p className="secondary small" data-testid="done-reward">
          Check <a href="#rewards">Your rewards</a> below for this wallet&apos;s balance.
        </p>
      );
  }
}

/** Step 4: celebratory, pixel-native onchain reveal and tidy receipt. */
export function DonePanel({ outcome, owner, remainingLegacy, rewardEnds, onNextBatch }: DonePanelProps) {
  const { migrated, reward, hash, blockNumber } = outcome;
  const count = migrated.length;
  const scale = revealScale(count);

  return (
    <div className="migrate-panel migrate-panel-enter migrate-receipt" data-testid="done-panel" data-reward={reward.kind}>
      <div className="migrate-done-head">
        <span className="migrate-done-kicker">
          <span className="migrate-done-mark" aria-hidden="true" />
          Live from Ethereum
        </span>
        <h2>
          {count === 1
            ? `#${migrated[0].toString()} is permanently onchain`
            : `${punkCount(count)} are permanently onchain`}
        </h2>
        <p className="secondary">
          Drawn directly by the onchain contract under the exact same {count === 1 ? "number" : "numbers"}.
        </p>
      </div>

      <div className="migrate-reveal-stage">
        <div className="migrate-reveals">
          {migrated.map((id, index) => (
            <PunkReveal key={id.toString()} tokenId={Number(id)} scale={scale} index={index} />
          ))}
        </div>
      </div>

      <RewardBanner reward={reward} rewardEnds={rewardEnds} />

      {reward.kind === "pending" && owner ? (
        <WithdrawPending owner={owner} amountWei={reward.amountWei} rewardEnds={rewardEnds} />
      ) : null}

      <div className="migrate-receipt-meta">
        <span>
          Tx{" "}
          <a className="mono" href={explorerTxUrl(hash)} rel="noreferrer" target="_blank" title={hash}>
            {shortAddress(hash)} ↗
          </a>
        </span>
        <span aria-hidden="true">·</span>
        <span className="num">Block {formatCount(blockNumber)}</span>
        <span aria-hidden="true" className="migrate-no-print">·</span>
        <Button variant="text" className="migrate-no-print" onClick={() => window.print()}>
          Print receipt
        </Button>
      </div>

      <div className="migrate-actions migrate-no-print">
        {remainingLegacy !== null && remainingLegacy > 0 ? (
          <Button variant="primary" className="migrate-cta" onClick={onNextBatch} data-testid="next-batch">
            Migrate next batch ({punkCount(remainingLegacy)} left)
            <span className="migrate-cta-arrow" aria-hidden="true">→</span>
          </Button>
        ) : null}
        {count > 0 ? (
          <>
            <ButtonLink href={`/punk/${migrated[0]}#verification`} variant={remainingLegacy ? "secondary" : "primary"}>
              Verify pixel-for-pixel
            </ButtonLink>
            <ButtonLink href={`/punk/${migrated[0]}`}>View #{migrated[0].toString()}</ButtonLink>
          </>
        ) : null}
      </div>

      <p className="secondary small migrate-no-print">
        Marketplaces may take a few minutes to index the new tokens; the artwork is already readable onchain.
      </p>
    </div>
  );
}
