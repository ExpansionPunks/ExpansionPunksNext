export type MobileWalletLink = { name: string; href: string };

type PageLocation = Pick<Location, "origin" | "host" | "pathname">;

/** iPadOS Safari reports a Mac user agent, so a Mac with a touch screen counts as a tablet. */
export function isMobileDevice(userAgent: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod|Android/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
}

/**
 * Links that open the current page in a wallet app's own browser, where the wallet
 * injects a provider. Mobile Safari and Chrome never have one. Only wallets with a
 * documented link that still resolves are listed (checked 2026-12-24: Coinbase's
 * go.cb-w.com is down and Trust's open_url redirects to its homepage).
 *
 * https://docs.metamask.com/metamask-connect/evm/guides/metamask-exclusive/use-deeplinks/
 * https://docs.phantom.com/phantom-deeplinks/other-methods/browse
 */
export function mobileWalletLinks({ origin, host, pathname }: PageLocation): MobileWalletLink[] {
  return [
    { name: "MetaMask", href: `https://link.metamask.io/dapp/${host}${pathname}` },
    {
      name: "Phantom",
      href: `https://phantom.com/ul/browse/${encodeURIComponent(origin + pathname)}?ref=${encodeURIComponent(origin)}`,
    },
  ];
}
