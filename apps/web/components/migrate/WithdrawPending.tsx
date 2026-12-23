"use client";

import { useState } from "react";
import { isAddress, isAddressEqual, zeroAddress, type Address } from "viem";
import { useWalletClient } from "wagmi";
import { Button } from "@/components/ui/Button";
import { TextInput } from "@/components/ui/TextInput";
import { TxNotice } from "@/components/migrate/TxNotice";
import { useTxRunner } from "@/components/migrate/useTxRunner";
import { exactEth, formatDeadline, formatEth } from "@/lib/display-format";
import { rewardsContract } from "@/lib/rewards-contracts";
import { stageConfig } from "@/lib/stage";
import { describeTxFailure } from "@/lib/tx-errors";

type WithdrawPendingProps = {
  owner: Address;
  amountWei: bigint;
  rewardEnds: number | null;
  onDone?: () => void;
};

/**
 * A base reward the migrating wallet refused (a contract wallet without a
 * payable receive, usually) is held by the distributor. `withdrawPending(to)`
 * sends it anywhere, which is the point: sending it back to the same wallet
 * would fail the same way.
 */
export function WithdrawPending({ owner, amountWei, rewardEnds, onDone }: WithdrawPendingProps) {
  const { data: walletClient } = useWalletClient({ chainId: stageConfig.chainId });
  const tx = useTxRunner(onDone);
  const [to, setTo] = useState("");
  const valid = isAddress(to) && !isAddressEqual(to, zeroAddress);

  if (tx.run.status === "confirmed") {
    return (
      <TxNotice tone="done" hash={tx.run.hash}>
        {formatEth(amountWei)} ETH sent to <span className="mono">{to}</span>.
      </TxNotice>
    );
  }

  return (
    <div className="migrate-withdraw" data-testid="withdraw-pending">
      <p>
        <strong className="num" title={exactEth(amountWei)}>
          {formatEth(amountWei)} ETH is waiting for you.
        </strong>{" "}
        This wallet couldn&apos;t receive it automatically. Send it to another address you control
        {rewardEnds ? ` before ${formatDeadline(rewardEnds)}` : ""}. After that it joins the final share for first-year
        migrators.
      </p>
      <label htmlFor="withdraw-to">Send to</label>
      <div className="migrate-input-row">
        <TextInput
          id="withdraw-to"
          variant="address"
          value={to}
          onChange={(event) => setTo(event.target.value.trim())}
        />
        <Button
          variant="primary"
          disabled={!valid || !walletClient || tx.busy || !rewardsContract.address}
          onClick={() =>
            void tx.start(() =>
              walletClient!.writeContract({
                account: owner,
                address: rewardsContract.address!,
                abi: rewardsContract.abi,
                functionName: "withdrawPending",
                args: [to as Address],
              }),
            )
          }
        >
          Send {formatEth(amountWei)} ETH
        </Button>
      </div>
      {to && !valid ? <p className="secondary small">That isn&apos;t a complete address.</p> : null}
      {tx.run.status === "signing" ? <TxNotice tone="waiting">Confirm in your wallet.</TxNotice> : null}
      {tx.run.status === "pending" ? (
        <TxNotice tone="waiting" hash={tx.run.hash}>
          Sent. Waiting for it to confirm…
        </TxNotice>
      ) : null}
      {tx.run.status === "failed" ? (
        <TxNotice tone="error" hash={tx.run.hash}>
          {describeTxFailure("withdraw", tx.run.failure, {
            chainLabel: stageConfig.chainLabel,
            sent: tx.run.hash !== undefined,
          })}
        </TxNotice>
      ) : null}
    </div>
  );
}
