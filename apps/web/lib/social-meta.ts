import type { Metadata } from "next";

/** Use a configured origin, never a request's Host header or a URL supplied in a share link. */
export function resolveSiteOrigin(...candidates: (string | undefined)[]): string {
  for (const candidate of candidates) {
    if (!candidate || !URL.canParse(candidate)) continue;
    const url = new URL(candidate);
    if (url.username || url.password) continue;
    if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
  }
  return "https://xpunksonchain.netlify.app";
}

export const siteOrigin = resolveSiteOrigin(process.env.NEXT_PUBLIC_SITE_URL, process.env.URL);
export const cardSize = { width: 1200, height: 630 };
export const pages = ["home", "collection", "project", "migration", "migrate"] as const;
export type PageCard = (typeof pages)[number];
export type SocialCard = PageCard | number;

/** Only public page names and exact five-digit punk IDs. No address, receipt or status fields. */
export function parseCard(file: string): SocialCard | null {
  if (/^1[0-9]{4}\.png$/.test(file)) return Number(file.slice(0, 5));
  return pages.find((page) => file === `${page}.png`) ?? null;
}

export function socialMetadata(
  card: SocialCard,
  title: string,
  description: string,
  alt: string,
): Metadata {
  const path = typeof card === "number" ? `/punk/${card}` : card === "home" ? "/" : `/${card}`;
  const url = siteOrigin + path;
  const image = { url: `${siteOrigin}/social/${card}.png`, alt, ...cardSize };
  const shareTitle = typeof card === "number" || card === "home" ? title : `${title} · xPunksOnchain`;
  return {
    title: card === "home" ? { absolute: title } : title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: "xPunksOnchain",
      title: shareTitle,
      description,
      url,
      images: [{ ...image, type: "image/png" }],
    },
    twitter: { card: "summary_large_image", title: shareTitle, description, images: [image] },
  };
}
