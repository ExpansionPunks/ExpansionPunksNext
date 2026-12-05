"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { isAddress, isAddressEqual, zeroAddress, type Address, type Hash } from "viem";
import { useAccount, useReadContract, useSwitchChain, useWalletClient } from "wagmi";
import { MigrateLabel } from "@/components/site/LaunchStatus";
import { Button, ButtonLink } from "@/components/ui/Button";
import { TextInput } from "@/components/ui/TextInput";
import { Tombstone } from "@/components/ui/Tombstone";
import { explorerAddressUrl, TxNotice } from "@/components/migrate/TxNotice";
import { useTxRunner, type TxRun } from "@/components/migrate/useTxRunner";
import { WalletButton } from "@/components/wallet/WalletButton";
import { WalletLine } from "@/components/wallet/WalletLine";
import { useRewardsStatus, type RewardsStatus } from "@/hooks/useRewardsStatus";
import { formatCount, formatDate, formatDeadline, punkCount, shortAddress } from "@/lib/display-format";
import { activeMigrationContracts, onchainMigrationAbi } from "@/lib/migration-contracts";
import { rewardsContract } from "@/lib/rewards-contracts";
import type { Phase } from "@/lib/rewards-phase";
import { officialLinks } from "@/lib/site-data";
import { stageConfig } from "@/lib/stage";
import { describeTxFailure, type TxAction } from "@/lib/tx-errors";

const MAX_SUPPLY = 10_000;
const DEAD_ADDRESS: Address = "0x000000000000000000000000000000000000dEaD";

const PHASE_LABEL: Record<Phase, string> = {
  "not-started": "Not funded yet",
  reward: "Reward window open",
  latch: "Final share open",
  terminal: "Closed",
};

/** Migration progress, the reward clock, and the two public actions: the final share and the sweep. */
export function CollectionStatus({ embedded = false }: { embedded?: boolean }) {
  const status = useRewardsStatus();
  const totalMigrated = useReadContract({
    address: activeMigrationContracts.current,
    abi: onchainMigrationAbi,
    functionName: "totalMigrated",
    chainId: activeMigrationContracts.chainId,
    query: { enabled: activeMigrationContracts.current !== undefined },
  });

  if (status.error || totalMigrated.isError) {
    return (
      <div className="status-page">
        <div className="status-block">
          <p>Couldn&apos;t read the contracts just now.</p>
          <Button
            onClick={() => {
              status.refetch();
              void totalMigrated.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (!status.ready || totalMigrated.data === undefined) return <p className="secondary">Reading the contracts…</p>;

  const migrated = Number(totalMigrated.data);
  const share = (migrated / MAX_SUPPLY) * 100;

  return (
    <div className="status-page" data-testid="collection-status">
      <section className="status-block" aria-label="Migration progress">
        <p className="status-figure num">
          {formatCount(migrated)} <span className="secondary">of {formatCount(MAX_SUPPLY)} migrated</span>
        </p>
        <div className="status-bar" role="presentation">
          <span className="status-bar-fill" style={{ width: `${Math.min(100, share)}%` }} />
        </div>
        <p className="secondary">
          {share.toFixed(1)}% of the collection is onchain.
          {status.totalYear1 !== null
            ? ` ${punkCount(Number(status.totalYear1))} migrated inside the 12-month reward window.`
            : null}
        </p>
      </section>

      <section className="status-block" aria-labelledby="status-clock">
        <h2 id="status-clock">Reward clock</h2>
        <Tombstone
          rows={[
            {
              label: "Now",
              value: (
                <span className="status-phase-pill" data-live={status.phase === "reward" || status.phase === "latch"}>
                  {status.phase === "reward" || status.phase === "latch" ? (
                    <span className="migrate-pulse-pip" aria-hidden="true" />
                  ) : null}
                  {status.phase ? PHASE_LABEL[status.phase] : "Unknown"}
                </span>
              ),
            },
            ...(status.rewardEnds !== null
              ? [
                  { label: "Base reward and participation claims close", value: formatDeadline(status.rewardEnds) },
                  { label: "Final share closes", value: formatDeadline(status.latchEnds!) },
                ]
              : [{ label: "Starts", value: "When the DAO treasury funds the reward contract" }]),
          ]}
        />
      </section>

      <Actions status={status} embedded={embedded} />
    </div>
  );
}

function useWalletState() {
  const { address, chainId, isConnected } = useAccount();
  const { switchChain, isPending } = useSwitchChain();
  const { data: walletClient } = useWalletClient({ chainId: stageConfig.chainId });
  return {
    address,
    isConnected,
    onChain: chainId === stageConfig.chainId,
    walletClient,
    switching: isPending,
    switchChain: () => switchChain({ chainId: stageConfig.chainId }),
  };
}

function Actions({ status, embedded }: { status: RewardsStatus; embedded: boolean }) {
  const wallet = useWalletState();
  const latch = useTxRunner(status.refetch);
  const sweep = useTxRunner(status.refetch);
  const contract = rewardsContract.address as Address;

  const walletGate = !wallet.isConnected ? (
    <WalletButton variant="secondary" />
  ) : !wallet.onChain ? (
    <Button disabled={wallet.switching} onClick={wallet.switchChain}>
      {wallet.switching ? "Switching…" : `Switch to ${stageConfig.chainLabel}`}
    </Button>
  ) : null;

  const showLatch = !embedded || status.phase === "latch";
  const showSweep = !embedded || status.phase === "terminal";

  return (
    <>
      {showLatch ? (
        <section className="status-block" aria-labelledby="status-latch">
          <h2 id="status-latch">Final share</h2>
          <p>
            After the first 12 months, whatever is left in the reward contract is split among the wallets that migrated in
            that year, by punks migrated. It can be claimed until month 24.
          </p>
          <LatchBody
            status={status}
            wallet={wallet}
            walletGate={walletGate}
            run={latch.run}
            busy={latch.busy}
            onClaim={(destination) =>
              void latch.start(() =>
                wallet.walletClient!.writeContract({
                  account: wallet.address!,
                  address: contract,
                  abi: rewardsContract.abi,
                  functionName: "claimLatch",
                  args: [destination],
                }),
              )
            }
          />
          <RunNotice action="latch" run={latch.run} />
        </section>
      ) : null}

      {showSweep ? (
        <section className="status-block" aria-labelledby="status-sweep">
          <h2 id="status-sweep">Sweep</h2>
          <p>
            After month 24 anyone can send what remains to the sweep address set at deployment
            {status.sweepAddress ? (
              <>
                {" "}
                <a className="mono" href={explorerAddressUrl(status.sweepAddress)} rel="noreferrer" target="_blank">
                  {shortAddress(status.sweepAddress)}
                </a>
              </>
            ) : null}
            {!status.sweepAddress || !isAddressEqual(status.sweepAddress, DEAD_ADDRESS)
              ? ", a stewardship Safe managed by the original developer"
              : null}
            . It can happen once, and leaves the reward contract empty.
          </p>
          {status.swept ? (
            <p>Swept.</p>
          ) : status.phase !== "terminal" ? (
            <p className="secondary">
              Opens{status.latchEnds !== null ? ` ${formatDate(status.latchEnds)}` : " after month 24"}.
            </p>
          ) : (
            walletGate ?? (
              <Button
                disabled={sweep.busy || !wallet.walletClient}
                onClick={() =>
                  void sweep.start(() =>
                    wallet.walletClient!.writeContract({
                      account: wallet.address!,
                      address: contract,
                      abi: rewardsContract.abi,
                      functionName: "sweep",
                      args: [],
                    }),
                  )
                }
              >
                Sweep the remainder
              </Button>
            )
          )}
          <RunNotice action="sweep" run={sweep.run} />
        </section>
      ) : null}

      {showLatch || showSweep ? <WalletLine /> : null}

      {embedded ? null : (
        <>
          <div className="migrate-actions">
            <ButtonLink href="/migrate" variant="primary">
              <MigrateLabel />
            </ButtonLink>
          </div>
          <nav className="migrate-more" aria-label="More">
            <Link href="/migration">How migration works</Link>
            <Link href="/collection">The collection</Link>
            <a href={officialLinks.discord} rel="noreferrer" target="_blank">
              Questions on Discord
            </a>
          </nav>
        </>
      )}
    </>
  );
}

function LatchBody({
  status,
  wallet,
  walletGate,
  run,
  busy,
  onClaim,
}: {
  status: RewardsStatus;
  wallet: ReturnType<typeof useWalletState>;
  walletGate: ReactNode;
  run: TxRun;
  busy: boolean;
  onClaim: (destination: Address) => void;
}) {
  const [redirect, setRedirect] = useState(false);
  const [to, setTo] = useState("");

  if (status.phase === "not-started" || status.phase === "reward") {
    return (
      <p className="secondary">Opens{status.rewardEnds !== null ? ` ${formatDate(status.rewardEnds)}` : " after month 12"}.</p>
    );
  }
  if (status.phase === "terminal") return <p className="secondary">Closed{status.latchEnds ? ` on ${formatDate(status.latchEnds)}` : ""}.</p>;
  if (walletGate) return walletGate;
  if (status.latchClaimed || run.status === "confirmed") return <p>This wallet has claimed its final share.</p>;
  if (status.migratedCount === BigInt(0)) {
    return <p className="secondary">Only wallets that migrated in the first year share in this.</p>;
  }

  const destination = redirect ? to : (wallet.address ?? "");
  const destinationValid = isAddress(destination) && !isAddressEqual(destination, zeroAddress);

  return (
    <>
      <label className="reward-redirect">
        <input type="checkbox" checked={redirect} onChange={(event) => setRedirect(event.target.checked)} /> Send to a
        different address
      </label>
      {redirect ? (
        <>
          <TextInput
            variant="address"
            aria-label="Send the final share to"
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
          disabled={busy || !wallet.walletClient || !destinationValid}
          onClick={() => onClaim(destination as Address)}
        >
          Claim this wallet&apos;s final share
        </Button>
        <span className="secondary small">Open until {formatDeadline(status.latchEnds!)}.</span>
      </div>
    </>
  );
}

function RunNotice({ action, run }: { action: TxAction; run: TxRun }) {
  const hash: Hash | undefined = "hash" in run ? run.hash : undefined;
  if (run.status === "signing") return <TxNotice tone="waiting">Confirm in your wallet.</TxNotice>;
  if (run.status === "pending") return <TxNotice tone="waiting" hash={hash}>Sent. Waiting for it to confirm…</TxNotice>;
  if (run.status === "confirmed") return <TxNotice tone="done" hash={hash}>Confirmed.</TxNotice>;
  if (run.status === "failed") {
    return (
      <TxNotice tone="error" hash={hash}>
        {describeTxFailure(action, run.failure, { chainLabel: stageConfig.chainLabel, sent: hash !== undefined })}
      </TxNotice>
    );
  }
  return null;
}
