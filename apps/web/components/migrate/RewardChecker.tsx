"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isAddress, isAddressEqual, zeroAddress, type Address } from "viem";
import { useReadContract } from "wagmi";
import { mainnet } from "wagmi/chains";
import { EvidenceLink } from "@/components/site/EvidenceLink";
import { Button } from "@/components/ui/Button";
import { TextInput } from "@/components/ui/TextInput";
import { WalletButton } from "@/components/wallet/WalletButton";
import { useViewerWallet } from "@/components/wallet/useViewerWallet";
import { enumerableOwnerAbi } from "@/lib/collection-contracts";
import { exactEth, formatCount, formatDate, formatEth, punkCount, shortAddress } from "@/lib/display-format";
import { evidenceLinks } from "@/lib/evidence-links";
import {
  parsePreviewIndex,
  PREVIEW_BASE_URL,
  rewardPreview,
  RULES,
  shardEntryFor,
  shardKey,
  type PreviewIndex,
  type RewardPreview,
  type RuleId,
} from "@/lib/rewards-preview";
import { MAINNET_LEGACY_ADDRESS } from "@/lib/stage";

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

function usePreviewData(address: Address | undefined) {
  const index = useQuery({
    queryKey: ["rewards-preview", "index"],
    staleTime: Infinity,
    queryFn: async () => parsePreviewIndex(await fetchJson(`${PREVIEW_BASE_URL}/index.json`)),
  });
  const key = address ? shardKey(address) : null;
  const shard = useQuery({
    queryKey: ["rewards-preview", "shard", key],
    enabled: key !== null,
    staleTime: Infinity,
    queryFn: () => fetchJson(`${PREVIEW_BASE_URL}/shards/${key}.json`),
  });
  // Always Ethereum: the estimate is for the real collection, whatever network the site points at.
  const balance = useReadContract({
    address: MAINNET_LEGACY_ADDRESS,
    abi: enumerableOwnerAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: mainnet.id,
    query: { enabled: Boolean(address) },
  });
  return { index, shard, balance };
}

const isoDate = (iso: string) => formatDate(Math.floor(Date.parse(iso) / 1000));

export type CheckerState =
  | { kind: "disconnected"; offerConnect: boolean }
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; preview: RewardPreview };

/**
 * The pre-launch estimate for one wallet. Reads either the connected wallet
 * or any pasted read-only 0x address.
 */
export function RewardChecker({ offerConnect }: { offerConnect: boolean }) {
  const { address: connected } = useViewerWallet();
  const [input, setInput] = useState("");
  const [manualAddress, setManualAddress] = useState<Address | undefined>(undefined);
  const [inputError, setInputError] = useState<string | null>(null);
  const address = manualAddress ?? connected;
  const { index, shard, balance } = usePreviewData(address);

  if (index.isError) {
    return <p className="secondary">The reward data didn&apos;t load. Refresh to try again.</p>;
  }
  if (!index.data) return <p className="secondary">Loading the reward data…</p>;

  const state: CheckerState = !address
    ? { kind: "disconnected", offerConnect }
    : shard.isError || balance.isError
      ? { kind: "failed" }
      : !shard.data || balance.data === undefined
        ? { kind: "loading" }
        : { kind: "ready", preview: rewardPreview(index.data, shardEntryFor(shard.data, address), Number(balance.data)) };

  const submitAddress = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) {
      setManualAddress(undefined);
      setInputError(null);
      return;
    }
    if (!isAddress(trimmed) || isAddressEqual(trimmed, zeroAddress)) {
      setInputError("Enter a valid Ethereum address (0x…).");
      return;
    }
    setInputError(null);
    setManualAddress(trimmed as Address);
  };

  return (
    <div className="reward-checker-wrap">
      <RewardCheckerView
        index={index.data}
        state={state}
        checkedAddress={manualAddress}
        onClearManual={() => {
          setManualAddress(undefined);
          setInput("");
          setInputError(null);
        }}
        lookupForm={
          <form className="reward-lookup" onSubmit={submitAddress}>
            <label htmlFor="reward-lookup-address" className="small secondary">
              {connected ? "Or check another address (read-only)" : "Check any address (read-only, no wallet needed)"}
            </label>
            <div className="migrate-input-row">
              <TextInput
                id="reward-lookup-address"
                variant="address"
                placeholder="0x…"
                value={input}
                onChange={(event) => setInput(event.target.value)}
              />
              <Button type="submit" variant="secondary">
                Check
              </Button>
            </div>
            {inputError ? (
              <p className="secondary small" role="alert">
                {inputError}
              </p>
            ) : null}
          </form>
        }
      />
    </div>
  );
}

export function RewardCheckerView({
  index: data,
  state,
  checkedAddress,
  onClearManual,
  lookupForm,
}: {
  index: PreviewIndex;
  state: CheckerState;
  checkedAddress?: Address;
  onClearManual?: () => void;
  lookupForm?: React.ReactNode;
}) {
  const label = (
    <div className="reward-label" data-testid="reward-provisional">
      <p>
        <strong>{data.provisional ? "SNAP-01 reward preview." : "Final reward amounts."}</strong> Derived from the
        November 6, 2026 treasury snapshot. Claims open once the DAO treasury funds the reward contract.
      </p>
      <p className="secondary small">
        Participation scored at block <span className="num">{formatCount(data.snapshot.block)}</span> (
        {isoDate(data.snapshot.iso)}). Treasury pinned at block <span className="num">{formatCount(data.treasury.block)}</span>{" "}
        ({isoDate(data.treasury.blockTimestamp)}).
      </p>
    </div>
  );

  if (state.kind !== "ready") {
    return (
      <div className="reward-checker" data-testid="reward-checker" data-state={state.kind}>
        {label}
        {state.kind === "disconnected" ? (
          <>
            <p>Connect a wallet or paste an Ethereum address below to see its reward breakdown.</p>
            {state.offerConnect ? <WalletButton variant="secondary" /> : <p className="secondary">Paste any address below to see its reward breakdown.</p>}
            {lookupForm}
          </>
        ) : state.kind === "failed" ? (
          <>
            <p className="secondary">Couldn&apos;t look this wallet up just now. Refresh to try again.</p>
            {lookupForm}
          </>
        ) : (
          <p className="secondary">Looking this wallet up…</p>
        )}
      </div>
    );
  }

  const { participation, base } = state.preview;
  const rules = participation.kind === "not-scored" ? [] : participation.rules;

  return (
    <div
      className="reward-checker migrate-panel-enter"
      data-testid="reward-checker"
      data-participation={participation.kind}
    >
      {label}
      {checkedAddress ? (
        <p className="secondary small">
          Showing rewards for <span className="mono">{shortAddress(checkedAddress)}</span>.{" "}
          {onClearManual ? (
            <button type="button" className="btn-text" onClick={onClearManual}>
              Clear
            </button>
          ) : null}
        </p>
      ) : null}
      <div className="reward-cards">
        <div className="reward-card" data-earned={base.punks > 0}>
          <span className="reward-card-kicker">Base reward</span>
          <div className="reward-card-body" data-testid="preview-base">
            {base.punks > 0 ? (
              <>
                <strong className="reward-card-figure num" title={exactEth(base.totalWei)}>
                  <span className="migrate-reward-pip" aria-hidden="true" />
                  +{formatEth(base.totalWei)} ETH
                </strong>
                <p className="secondary small">
                  {punkCount(base.punks)} held now, paid automatically when migrated during year 1.
                </p>
              </>
            ) : (
              <>
                <strong className="reward-card-figure num secondary">0 ETH</strong>
                <p className="secondary small">
                  No legacy xPunks held ({formatEth(base.perPunkWei, 4)} ETH paid per punk migrated in year 1).
                </p>
              </>
            )}
          </div>
        </div>

        <div className="reward-card" data-earned={participation.kind === "estimate"}>
          <span className="reward-card-kicker">Participation reward</span>
          <div className="reward-card-body" data-testid="preview-participation">
            {participation.kind === "estimate" ? (
              <>
                <strong className="reward-card-figure num" title={exactEth(participation.amountWei)}>
                  <span className="migrate-reward-pip" aria-hidden="true" />
                  +{formatEth(participation.amountWei)} ETH
                </strong>
                <p className="secondary small">
                  Earned from holding history &amp; DAO votes. Unlocks once this wallet migrates at least one punk.
                </p>
              </>
            ) : participation.kind === "below-minimum" ? (
              <>
                <strong className="reward-card-figure num secondary">0 ETH</strong>
                <p className="secondary small">
                  Wallet scored below the {formatEth(participation.minimumWei)} ETH minimum payout.
                </p>
              </>
            ) : (
              <>
                <strong className="reward-card-figure num secondary">0 ETH</strong>
                <p className="secondary small">Not on the participation snapshot list.</p>
              </>
            )}
          </div>
        </div>
      </div>

      {rules.length > 0 ? (
        <div className="reward-points">
          <span className="reward-card-kicker">Points earned for</span>
          <RuleList rules={rules} />
        </div>
      ) : null}

      {lookupForm}
      <p className="secondary small">
        <EvidenceLink href={evidenceLinks.rewards.methodology}>
          How participation rewards are calculated
        </EvidenceLink>
      </p>
    </div>
  );
}

function RuleList({ rules }: { rules: RuleId[] }) {
  return (
    <ul className="reward-chips">
      {rules.map((rule) => (
        <li key={rule}>{RULES[rule].label}</li>
      ))}
    </ul>
  );
}
