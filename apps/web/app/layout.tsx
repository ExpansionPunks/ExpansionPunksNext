import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { DevAnnotator } from "@/components/dev/DevAnnotator";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { WalletProviders } from "@/components/wallet/WalletProviders";
import { siteOrigin } from "@/lib/social-meta";
import "./globals.css";

// Keep the Latin fonts in the release tree so builds don't depend on a font CDN.
const text = localFont({
  src: "../public/fonts/hanken-grotesk-latin.woff2",
  weight: "100 900",
  variable: "--font-text",
  display: "swap",
});

const mono = localFont({
  src: [
    { path: "../public/fonts/ibm-plex-mono-latin-400.woff2", weight: "400" },
    { path: "../public/fonts/ibm-plex-mono-latin-500.woff2", weight: "500" },
  ],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  title: {
    default: "xPunksOnchain",
    template: "%s · xPunksOnchain",
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={`${text.variable} ${mono.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <WalletProviders>
          <SiteHeader />
          <main id="main" tabIndex={-1}>
            {children}
          </main>
          <SiteFooter />
          {process.env.NODE_ENV === "development" ? <DevAnnotator /> : null}
        </WalletProviders>
      </body>
    </html>
  );
}
