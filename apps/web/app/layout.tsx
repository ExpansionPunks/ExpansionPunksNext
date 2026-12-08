import type { Metadata } from "next";
import { Hanken_Grotesk, IBM_Plex_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { DevAnnotator } from "@/components/dev/DevAnnotator";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { WalletProviders } from "@/components/wallet/WalletProviders";
import "./globals.css";

// next/font downloads these at build time and serves them from the site itself,
// so there is no font CDN request and no licence to renew (both OFL).
const text = Hanken_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-text",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
});

const description =
  "10,000 ExpansionPunks from 2021, each 24 by 24 pixels. The art is moving fully onchain on Ethereum.";
// Netlify sets URL at build time; social cards need absolute image URLs.
const configuredSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? process.env.URL)?.trim();
const metadataBase =
  configuredSiteUrl && URL.canParse(configuredSiteUrl)
    ? new URL(configuredSiteUrl)
    : undefined;

// Icons and the social image come from the icon.png, apple-icon.png and
// opengraph-image.png files next to this layout.
export const metadata: Metadata = {
  metadataBase,
  title: {
    default: "ExpansionPunks",
    template: "%s · ExpansionPunks",
  },
  description,
  openGraph: {
    type: "website",
    siteName: "ExpansionPunks",
  },
  twitter: {
    card: "summary_large_image",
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
