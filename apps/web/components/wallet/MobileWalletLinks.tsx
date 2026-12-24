import { buttonClass } from "@/components/ui/Button";
import { mobileWalletLinks } from "@/lib/mobile-wallets";

/** Shown on phones without an injected wallet. Browser-only: it reads the current address. */
export function MobileWalletLinks({ variant }: { variant: "primary" | "secondary" }) {
  return (
    <div className="wallet-control" data-testid="wallet-mobile-links">
      <div className="wallet-mobile-links">
        {mobileWalletLinks(window.location).map(({ name, href }) => (
          <a key={name} className={buttonClass(variant)} href={href}>
            Open in {name}
          </a>
        ))}
      </div>
      <p className="wallet-feedback">
        On a phone, connect from inside your wallet app. Using another wallet? Open{" "}
        <span className="mono">{window.location.host}</span> in its built-in browser.
      </p>
    </div>
  );
}
