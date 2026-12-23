import { Button } from "@/components/ui/Button";
import { WalletButton } from "@/components/wallet/WalletButton";
import type { FlowEnvironment } from "@/components/migrate/useMigrationFlow";

type ConnectPanelProps = {
  environment: Exclude<FlowEnvironment, { kind: "ready" }>;
  chainLabel: string;
  switching: boolean;
  onSwitch: () => void;
  onRetry: () => void;
};

/** Step 1: everything that has to be true before a holder can choose punks. */
export function ConnectPanel({ environment, chainLabel, switching, onSwitch, onRetry }: ConnectPanelProps) {
  switch (environment.kind) {
    case "unfunded":
      return (
        <div className="migrate-panel" data-testid="connect-unfunded">
          <h2>Migration hasn&apos;t opened yet.</h2>
          <p>
            The contracts are deployed, but the reward contract isn&apos;t funded yet. Migration
            opens once the DAO treasury funds it. Until then this page won&apos;t ask you to sign
            anything.
          </p>
        </div>
      );
    case "disconnected":
      return (
        <div className="migrate-panel migrate-panel-enter" data-testid="connect-disconnected">
          <h2>Connect the wallet holding your xPunks</h2>
          <p className="secondary">
            Connecting only reads which punks you hold. Nothing is signed until you confirm.
          </p>
          <WalletButton />
        </div>
      );
    case "wrong-network":
      return (
        <div className="migrate-panel migrate-panel-enter" data-testid="connect-wrong-network">
          <h2>Your wallet is on {environment.walletNetwork ?? "another network"}</h2>
          <p className="secondary">Migration runs on {chainLabel}. Switch networks to continue.</p>
          <div className="migrate-actions">
            <Button variant="primary" disabled={switching} onClick={onSwitch}>
              {switching ? "Switching…" : `Switch to ${chainLabel}`}
            </Button>
          </div>
        </div>
      );
    case "loading":
      return (
        <div className="migrate-panel migrate-panel-enter" data-testid="connect-loading">
          <div className="migrate-inline-loader secondary" role="status">
            <span className="migrate-pixel-loader" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>Looking up your punks…</span>
          </div>
        </div>
      );
    case "read-failed":
      return (
        <div className="migrate-panel" data-testid="connect-read-failed">
          <h2>Couldn&apos;t verify the migration details.</h2>
          <p>
            We couldn&apos;t confirm your holdings or the reward contract on {chainLabel}.
            You won&apos;t be asked to sign until both checks pass.
          </p>
          <div className="migrate-actions">
            <Button onClick={onRetry}>Try again</Button>
          </div>
        </div>
      );
  }
}
