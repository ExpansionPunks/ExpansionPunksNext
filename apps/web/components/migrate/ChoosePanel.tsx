import type { CSSProperties } from "react";
import Link from "next/link";
import { FROM_MINE } from "@/components/collection/PunkBackLink";
import { Button } from "@/components/ui/Button";
import { PunkImage } from "@/components/ui/PunkImage";
import { MissingPunkCheck } from "@/components/migrate/MissingPunkCheck";
import type { Holdings, RewardTerms } from "@/components/migrate/useMigrationFlow";
import { exactEth, formatCount, formatEth, punkCount } from "@/lib/display-format";
import { MIGRATION_CAP, type Batch } from "@/lib/migration-flow";

type ChoosePanelProps = {
  holdings: Holdings;
  selection: Batch;
  terms: RewardTerms;
  onToggle: (id: bigint) => void;
  onSelectFirst: () => void;
  onClear: () => void;
  onReview: () => void;
};

const ONCHAIN_PREVIEW = 12;

export function ChoosePanel({
  holdings,
  selection,
  terms,
  onToggle,
  onSelectFirst,
  onClear,
  onReview,
}: ChoosePanelProps) {
  const { legacy, onchain } = holdings;
  const picked = new Set(selection);
  const full = selection.length >= MIGRATION_CAP;
  const totalRewardWei = terms.kind === "paid" ? terms.basePerPunkWei * BigInt(selection.length) : null;

  return (
    <div className="migrate-panel migrate-panel-enter" data-testid="choose-panel">
      {legacy.length === 0 ? (
        <>
          <h2>No legacy xPunks in this wallet</h2>
          <p className="secondary">
            Check that you connected the right address.
            {onchain.length > 0 ? " Your migrated punks are shown below." : null}
          </p>
        </>
      ) : (
        <>
          <div className="migrate-panel-head">
            <h2>Pick punks to move onchain</h2>
            <p className="secondary">
              {legacy.length <= MIGRATION_CAP
                ? `${punkCount(legacy.length)} ready to move in a single transaction.`
                : `${formatCount(legacy.length)} legacy punks in this wallet. Move up to ${MIGRATION_CAP} per transaction.`}
            </p>
          </div>

          <div className="migrate-selection-bar">
            <span className="num migrate-selection-summary" data-testid="selection-count">
              {formatCount(selection.length)} of {formatCount(Math.min(legacy.length, MIGRATION_CAP))} selected
            </span>
            <span className="migrate-selection-tools">
              <Button variant="text" onClick={onSelectFirst}>
                {legacy.length > MIGRATION_CAP ? `First ${MIGRATION_CAP}` : "Select all"}
              </Button>
              <Button variant="text" onClick={onClear} disabled={selection.length === 0}>
                Clear
              </Button>
            </span>
          </div>

          <ul className="migrate-pick-grid" aria-label="Your legacy xPunks">
            {legacy.map((id, index) => {
              const checked = picked.has(id);
              const blocked = !checked && full;
              return (
                <li
                  key={id.toString()}
                  className="migrate-tile-item"
                  style={{ "--stagger": `${Math.min(index, 14) * 24}ms` } as CSSProperties}
                >
                  <label className="migrate-tile" data-checked={checked} data-blocked={blocked}>
                    <input
                      className="visually-hidden"
                      type="checkbox"
                      checked={checked}
                      disabled={blocked}
                      onChange={() => onToggle(id)}
                      data-testid={`pick-${id}`}
                    />
                    <span className="migrate-tile-check" aria-hidden="true">
                      {checked ? "✓" : ""}
                    </span>
                    <PunkImage tokenId={Number(id)} scale={3} alt="" />
                    <span className="num migrate-tile-id">#{id.toString()}</span>
                  </label>
                </li>
              );
            })}
          </ul>

          {full && legacy.length > MIGRATION_CAP ? (
            <p className="secondary small">
              Batch cap reached ({MIGRATION_CAP}). You can migrate the remaining {punkCount(legacy.length - MIGRATION_CAP)}{" "}
              right after.
            </p>
          ) : null}

          {holdings.walletType === "contract" ? (
            <p className="migrate-note">
              Contract wallet detected. If your wallet cannot receive ETH directly, your base reward is held safely in
              the reward contract to withdraw to any address.
            </p>
          ) : null}

          <div className="migrate-dock">
            <div className="migrate-dock-summary">
              <span className="migrate-dock-count num">
                {selection.length === 0 ? "None selected" : punkCount(selection.length)}
              </span>
              {totalRewardWei !== null && selection.length > 0 ? (
                <span className="migrate-dock-reward num" title={exactEth(totalRewardWei)}>
                  +{formatEth(totalRewardWei)} ETH reward
                </span>
              ) : null}
            </div>
            <Button
              variant="primary"
              className="migrate-cta"
              disabled={selection.length === 0}
              onClick={onReview}
              data-testid="to-review"
            >
              {selection.length === 0 ? (
                "Select at least one punk"
              ) : (
                <>
                  Continue <span className="migrate-cta-arrow" aria-hidden="true">→</span>
                </>
              )}
            </Button>
          </div>
        </>
      )}

      <MissingPunkCheck owner={holdings.owner} />

      {onchain.length > 0 ? (
        <div className="migrate-onchain">
          <h3>
            Already onchain <span className="num secondary">({formatCount(onchain.length)})</span>
          </h3>
          <ul>
            {onchain.slice(0, ONCHAIN_PREVIEW).map((id) => (
              <li key={id.toString()}>
                <Link href={`/punk/${id}?from=${FROM_MINE}`} aria-label={`ExpansionPunk #${id}`}>
                  <PunkImage tokenId={Number(id)} scale={2} alt="" />
                </Link>
              </li>
            ))}
            {onchain.length > ONCHAIN_PREVIEW ? (
              <li className="secondary small num">+{formatCount(onchain.length - ONCHAIN_PREVIEW)}</li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
