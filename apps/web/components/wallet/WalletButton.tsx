"use client";

import { useState } from "react";
import { useConnect } from "wagmi";
import type { Connector } from "wagmi";
import { Button } from "@/components/ui/Button";
import { MobileWalletLinks } from "@/components/wallet/MobileWalletLinks";
import { useWalletOptions } from "@/components/wallet/useWalletOptions";
import { WalletPickerPopover } from "@/components/wallet/WalletPickerPopover";
import { isMobileDevice } from "@/lib/mobile-wallets";
import type { WalletOption } from "@/lib/wallet-options";

function describeConnectionError(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("reject") || message.includes("denied")) return "You cancelled the connection in your wallet.";
  if (message.includes("provider") || message.includes("not found")) return "No browser wallet was found.";
  return "The wallet didn't connect. Try again, or unlock it first.";
}

/** Connects a browser wallet. With several installed, offers a short picker. */
export function WalletButton({ variant = "primary" }: { variant?: "primary" | "secondary" }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { connectAsync, isPending } = useConnect();
  const { options, injectedWalletAvailable } = useWalletOptions();

  const connectTo = async (option: WalletOption) => {
    setPendingId(option.id);
    setErrorId(null);
    setErrorMessage(null);
    try {
      // option.connector is a real wagmi Connector at runtime; WalletConnectorLike is the
      // minimal shape the dedup logic needs.
      await connectAsync({ connector: option.connector as unknown as Connector });
      setPickerOpen(false);
    } catch (connectionError) {
      console.error("[WalletButton] connect failed", connectionError);
      setErrorId(option.id);
      setErrorMessage(describeConnectionError(connectionError));
    } finally {
      setPendingId(null);
    }
  };

  const begin = () => {
    setErrorId(null);
    setErrorMessage(null);
    if (options.length === 1) void connectTo(options[0]);
    else if (options.length > 1) setPickerOpen(true);
  };

  // The server render assumes a wallet, so this branch only ever runs in the browser.
  if (!injectedWalletAvailable && isMobileDevice(navigator.userAgent, navigator.maxTouchPoints)) {
    return <MobileWalletLinks variant={variant} />;
  }

  return (
    <div className="wallet-control">
      <Button
        variant={variant}
        disabled={isPending || options.length === 0 || !injectedWalletAvailable}
        onClick={begin}
        data-testid="wallet-connect"
      >
        {!injectedWalletAvailable ? "No wallet found" : isPending ? "Connecting…" : "Connect wallet"}
      </Button>
      {pickerOpen && options.length > 1 ? (
        <WalletPickerPopover
          options={options}
          pendingId={pendingId}
          errorId={errorId}
          errorMessage={errorMessage}
          onSelect={connectTo}
          onClose={() => {
            setPickerOpen(false);
            setErrorId(null);
            setErrorMessage(null);
          }}
        />
      ) : null}
      {!injectedWalletAvailable ? (
        <p className="wallet-feedback" role="status">
          Open this page in a browser with MetaMask, Rabby or another wallet extension.
        </p>
      ) : errorMessage && !pickerOpen ? (
        <p className="wallet-feedback" role="status">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
