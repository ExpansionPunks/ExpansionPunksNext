import type { ReactNode } from "react";
import type { Hash } from "viem";
import { stageConfig } from "@/lib/stage";

type TxNoticeProps = {
  tone: "waiting" | "error" | "done";
  children: ReactNode;
  hash?: Hash;
};

export const explorerTxUrl = (hash: Hash) => `${stageConfig.explorerBaseUrl}/tx/${hash}`;
export const explorerAddressUrl = (address: string) => `${stageConfig.explorerBaseUrl}/address/${address}`;

/** A transaction's status in one or two lines, with the explorer link once there is a hash. */
export function TxNotice({ tone, children, hash }: TxNoticeProps) {
  return (
    <div className="tx-notice" data-tone={tone} role={tone === "error" ? "alert" : "status"} data-testid="tx-notice">
      <p>{children}</p>
      {hash ? (
        <a href={explorerTxUrl(hash)} rel="noreferrer" target="_blank">
          View the transaction on Etherscan
        </a>
      ) : null}
    </div>
  );
}
