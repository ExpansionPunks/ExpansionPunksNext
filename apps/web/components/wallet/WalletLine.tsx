"use client";

import { useDisconnect } from "wagmi";
import { Button } from "@/components/ui/Button";
import { useViewerWallet } from "@/components/wallet/useViewerWallet";
import { shortAddress } from "@/lib/display-format";

/** One quiet line naming the connected wallet, with a way out. */
export function WalletLine() {
  const { address, isConnected } = useViewerWallet();
  const { disconnect, isPending } = useDisconnect();
  if (!address) return null;

  return (
    <p className="wallet-line" data-testid="wallet-line">
      <span>
        {isConnected ? "Connected" : "Viewing"} <span className="mono">{shortAddress(address)}</span>
      </span>
      {isConnected ? (
        <Button variant="text" disabled={isPending} onClick={() => disconnect()}>
          Disconnect
        </Button>
      ) : null}
    </p>
  );
}
