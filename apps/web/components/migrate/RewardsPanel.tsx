"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isAddress, isAddressEqual, zeroAddress, type Address, type Hash, type Hex } from "viem";
import { useWalletClient } from "wagmi";
import { EvidenceLink } from "@/components/site/EvidenceLink";
import { Button } from "@/components/ui/Button";
import { TextInput } from "@/components/ui/TextInput";
import { TxNotice } from "@/components/migrate/TxNotice";
import { useTxRunner } from "@/components/migrate/useTxRunner";
import { WithdrawPending } from "@/components/migrate/WithdrawPending";
import { useViewerWallet } from "@/components/wallet/useViewerWallet";
import { useRewardsStatus, type RewardsStatus } from "@/hooks/useRewardsStatus";
import { exactEth, formatDate, formatDeadline, formatEth, punkCount } from "@/lib/display-format";
import { evidenceLinks } from "@/lib/evidence-links";
import { loadParticipationMerkle, lookupParticipation, participationTreeMatches } from "@/lib/participation-proof";
import { IMMUTABLE, readPolicy } from "@/lib/read-policy";
import { rewardsContract } from "@/lib/rewards-contracts";
import { stageConfig } from "@/lib/stage";
import { describeTxFailure } from "@/lib/tx-errors";

async function devClaim(address: Address, amountWei: bigint, proof: Hex[]): Promise<Hash> {
  const response = await fetch("/api/dev-wallet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "claimParticipation", address, amountWei: amountWei.toString(), proof }),
  });
  const result = (await response.json()) as { error?: string; hash?: Hash };
  if (!response.ok || !result.hash) throw new Error(result.error ?? "Development claim failed.");
  return result.hash;
}

/** A wallet's real rewards, read from the funded distributor. */
export function RewardsPanel() {
  const viewer = useViewerWallet();
  const status = useRewardsStatus();
  const address = viewer.address;

  if (!address) return <p className="secondary">Connect your wallet above to see this wallet&apos;s rewards.</p>;
  if (status.error) {
    return (
      <div className="reward-checker">
        <p>Couldn&apos;t read the reward contract.</p>
        <Button onClick={status.refetch}>Try again</Button>
      </div>
    );
  }
  if (!status.ready) return <p className="secondary">Reading the reward contract…</p>;

  return (
    <div className="reward-checker migrate-panel-enter" data-testid="rewards-live">
      <p className="secondary small">
        ETH thank-you from the DAO treasury under XIP 25.{" "}
        <EvidenceLink href={evidenceLinks.rewards.methodology}>How it was calculated</EvidenceLink> ·{" "}
        <EvidenceLink href={evidenceLinks.rewards.merkle}>Merkle list</EvidenceLink>
      </p>
      <div className="reward-cards">
        <div className="reward-card" data-earned={Boolean(status.migratedCount && status.migratedCount > BigInt(0))}>
          <span className="reward-card-kicker">Base reward</span>
          <div className="reward-card-body">
            <BaseReward status={status} owner={address} />
          </div>
        </div>
        <div className="reward-card">
          <span className="reward-card-kicker">Participation reward</span>
          <div className="reward-card-body">
            <Participation
              status={status}
              owner={address}
              devSigner={viewer.isReadOnlyViewer && process.env.NODE_ENV === "development"}
            />
          </div>
        </div>
      </div>
      <div className="reward-final-line small secondary">
        <strong>Final share:</strong> <FinalShare status={status} />
      </div>
    </div>
  );
}

function BaseReward({ status, owner }: { status: RewardsStatus; owner: Address }) {
  const { basePerPunk, migratedCount, pending, rewardEnds, phase } = status;
  if (basePerPunk === null || rewardEnds === null) return null;
  const earned = migratedCount !== null ? basePerPunk * migratedCount : null;

  return (
    <>
      {phase === "reward" ? (
        <p>
          {formatEth(basePerPunk, 4)} ETH for each punk migrated by {formatDeadline(rewardEnds)}. It&apos;s paid
          automatically when you migrate.
        </p>
      ) : (
        <p>The base reward closed on {formatDate(rewardEnds)}.</p>
      )}
      {migratedCount !== null && migratedCount > BigInt(0) && earned !== null ? (
        <p>
          This wallet migrated {punkCount(Number(migratedCount))} inside the reward window, for{" "}
          <span className="num" title={exactEth(earned)}>
            {formatEth(earned)} ETH
          </span>
          .
        </p>
      ) : null}
      {pending !== null && pending > BigInt(0) && phase === "reward" ? (
        <WithdrawPending owner={owner} amountWei={pending} rewardEnds={rewardEnds} onDone={status.refetch} />
      ) : null}
    </>
  );
}

function Participation({ status, owner, devSigner }: { status: RewardsStatus; owner: Address; devSigner: boolean }) {
  const { data: walletClient } = useWalletClient({ chainId: stageConfig.chainId });
  const tx = useTxRunner(status.refetch);
  const [redirect, setRedirect] = useState(false);
  const [to, setTo] = useState("");
  const merkleUrl = stageConfig.rewardsMerkleUrl;

  const merkle = useQuery({
    queryKey: [IMMUTABLE, "participation-merkle", merkleUrl],
    enabled: Boolean(merkleUrl),
    ...readPolicy.immutable,
    queryFn: () => loadParticipationMerkle(merkleUrl!),
  });

  if (!merkleUrl) return <p className="secondary">The participation list isn&apos;t published yet.</p>;
  if (merkle.isError) return <p className="secondary">The participation list didn&apos;t load. Refresh to try again.</p>;
  if (!merkle.data || status.merkleRoot === null || status.participationTotal === null) {
    return <p className="secondary">Loading the participation list…</p>;
  }
  if (!participationTreeMatches(merkle.data, status.merkleRoot, status.participationTotal)) {
    return (
      <p>
        The published list doesn&apos;t match the reward contract, so claims are switched off here. Don&apos;t claim
        through any other site.
      </p>
    );
  }

  const allocation = lookupParticipation(merkle.data, owner);
  if (!allocation) return <p>This wallet isn&apos;t on the participation list.</p>;
  const amountWei = BigInt(allocation.amountWei);
  const amount = (
    <span className="num" title={exactEth(amountWei)}>
      {formatEth(amountWei)} ETH
    </span>
  );

  if (status.participationClaimed || tx.run.status === "confirmed") {
    return (
      <>
        <p>{amount}, claimed.</p>
        {tx.run.status === "confirmed" ? <TxNotice tone="done" hash={tx.run.hash}>Claim confirmed.</TxNotice> : null}
      </>
    );
  }
  if (status.phase !== "reward") {
    return <p>The 12-month claim window closed{status.rewardEnds ? ` on ${formatDate(status.rewardEnds)}` : ""}.</p>;
  }
  if (status.migratedCount === BigInt(0)) {
    return <p>This wallet has {amount} waiting. Migrate at least one punk from it to unlock the claim.</p>;
  }

  const destination = redirect ? to : owner;
  const destinationValid = isAddress(destination) && !isAddressEqual(destination, zeroAddress);

  return (
    <>
      <p>
        This wallet has a participation reward of {amount}. Claim by{" "}
        {status.rewardEnds ? formatDeadline(status.rewardEnds) : "the end of the reward window"}.
      </p>
      <label className="reward-redirect">
        <input type="checkbox" checked={redirect} onChange={(event) => setRedirect(event.target.checked)} /> Send to a
        different address
      </label>
      {redirect ? (
        <>
          <TextInput
            variant="address"
            aria-label="Send the participation reward to"
            placeholder="0x…"
            value={to}
            onChange={(event) => setTo(event.target.value.trim())}
          />
          {to && !destinationValid ? <p className="secondary small">Enter a valid non-zero Ethereum address.</p> : null}
        </>
      ) : null}
      <div className="migrate-actions">
        <Button
          variant="primary"
          className="migrate-cta"
          disabled={tx.busy || !destinationValid || (!walletClient && !devSigner)}
          onClick={() =>
            void tx.start(() =>
              devSigner
                ? devClaim(owner, amountWei, allocation.proof)
                : walletClient!.writeContract({
                    account: owner,
                    address: rewardsContract.address!,
                    abi: rewardsContract.abi,
                    functionName: "claimParticipation",
                    args: [amountWei, allocation.proof, destination as Address],
                  }),
            )
          }
          data-testid="claim-participation"
        >
          Claim {formatEth(amountWei)} ETH <span className="migrate-cta-arrow" aria-hidden="true">→</span>
        </Button>
      </div>
      {tx.run.status === "signing" ? (
        <div className="migrate-ceremony-status" role="status" data-testid="tx-notice">
          <span className="migrate-pulse-pip" aria-hidden="true" />
          <span>Confirm in your wallet…</span>
        </div>
      ) : null}
      {tx.run.status === "pending" ? (
        <TxNotice tone="waiting" hash={tx.run.hash}>
          <span className="migrate-inline-loader">
            <span className="migrate-pixel-loader" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>Claim sent. Waiting for confirmation…</span>
          </span>
        </TxNotice>
      ) : null}
      {tx.run.status === "failed" ? (
        <TxNotice tone="error" hash={tx.run.hash}>
          {describeTxFailure("claim", tx.run.failure, { chainLabel: stageConfig.chainLabel, sent: tx.run.hash !== undefined })}
        </TxNotice>
      ) : null}
    </>
  );
}

function FinalShare({ status }: { status: RewardsStatus }) {
  const { phase, rewardEnds, latchEnds } = status;
  if (rewardEnds === null || latchEnds === null) return null;
  if (phase === "reward") {
    return (
      <p>
        Opens {formatDate(rewardEnds)}. Rewards left after the first year are split among everyone who migrated in that
        year, by punks migrated.
      </p>
    );
  }
  if (phase === "latch") {
    return (
      <p>
        Open until {formatDeadline(latchEnds)}. <Link href="/migration#status">Claim it under Live status</Link>.
      </p>
    );
  }
  return <p>Closed on {formatDate(latchEnds)}.</p>;
}
