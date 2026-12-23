import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { tokenAttributes, tokenLayers, tokenType } from "@/components/collection/catalogue";
import { getCatalogue } from "@/components/collection/catalogue-data";
import { cardSize, type PageCard, type SocialCard } from "@/lib/social-meta";
import { BrandMark } from "./BrandMark";
import layerPaths from "./layer-paths.json";

const ink = "#141414";
const paper = "#f6f3ec";
const amber = "#ffbf00";
const plum = "#65234f";

// The site uses a variable WOFF2. Satori needs a fixed weight in WOFF or TTF.
// The social face is the same local Hanken Grotesk at 850 (public/fonts/OFL.txt).
const font = readFile(join(process.cwd(), "public/fonts/hanken-grotesk-social.woff"));

// The catalogue supplies the same ordered layers as the detail page. Each
// layer is drawn from precomputed pixel paths (scripts/build-layer-paths.mjs):
// newer Next.js image rendering drops PNGs nested inside an SVG, and paths also
// keep every pixel sharp. Only numeric coordinates and hex colours enter the SVG.
function portrait(id: number, x: number, y: number, scale: number) {
  const { data } = getCatalogue();
  const shapes = tokenLayers(data, id).flatMap(({ file }) => {
    const paths = (layerPaths as Record<string, Record<string, string>>)[file];
    if (!paths) throw new Error(`No pixel paths for ${file}; run scripts/build-layer-paths.mjs`);
    return Object.entries(paths).map(([rgba, d]) => {
      const alpha = parseInt(rgba.slice(6), 16);
      const opacity = alpha === 255 ? "" : ` fill-opacity="${(alpha / 255).toFixed(4)}"`;
      return `<path fill="#${rgba.slice(0, 6)}"${opacity} d="${d}"/>`;
    });
  });
  return `<g transform="translate(${x} ${y}) scale(${scale})" shape-rendering="crispEdges">${shapes.join("")}</g>`;
}

// All important copy stays inside the centre 1200 x 600 crop. Portraits use
// integer multiples of 24, including the small tiles in the catalogue grid.
const covers = {
  home:       { text: ["Punk art", "goes onchain."], cta: "Explore the collection", bg: amber, fg: ink, size: 103 },
  collection: { text: ["Find your", "punk."], cta: "Browse all 10,000", bg: ink, fg: paper, size: 117 },
  project:    { text: ["A wider", "Punkverse."], cta: "Read the story", bg: paper, fg: ink, size: 110 },
  migration:  { text: ["Same art.", "Same ID."], cta: "How migration works", bg: plum, fg: paper, size: 112 },
  migrate:    { text: ["Ready to", "migrate?"], cta: "Check migration status", bg: paper, fg: ink, size: 115 },
} satisfies Record<PageCard, object>;

function illustration(card: SocialCard): string {
  if (typeof card === "number") {
    return `<rect x="600" width="600" height="630" fill="${amber}"/>${portrait(card, 600, 30, 25)}`;
  }
  switch (card) {
    case "home":
      return portrait(18124, 540, -66, 29);
    case "collection": {
      const tiles = [18873, 10164, 10237, 10853, 13494, 12238, 10000, 18124, 10009].map((id, index) => {
        const x = 592 + (index % 3) * 198;
        const y = 21 + Math.floor(index / 3) * 198;
        return `<rect x="${x}" y="${y}" width="192" height="192" fill="${index === 4 ? paper : amber}"/>
          ${portrait(id, x, y, 8)}`;
      });
      return tiles.join("");
    }
    case "project":
      return `<rect x="610" width="590" height="630" fill="${amber}"/>
        ${portrait(10164, 510, 126, 21)}
        ${portrait(10853, 818, 126, 21)}
        ${portrait(12238, 718, 246, 16)}`;
    case "migration":
      return `<rect x="600" width="600" height="630" fill="${amber}"/>
        <rect x="900" width="300" height="630" fill="${paper}"/>
        ${portrait(13494, 600, 30, 25)}`;
    case "migrate":
      return `<rect x="600" width="600" height="630" fill="${ink}"/>
        <rect x="627" y="135" width="360" height="360" fill="${amber}"/>
        ${portrait(12238, 627, 135, 15)}
        <rect x="615" y="123" width="384" height="384" fill="none" stroke="${amber}" stroke-width="6"/>
        <rect x="921" y="149" width="52" height="52" fill="${ink}"/>
        <path fill="${paper}" d="M929 172H936V179H943V172H950V165H957V158H964V172H957V179H950V186H943V193H936V186H929Z"/>
        <rect x="1020" y="135" width="168" height="168" fill="${paper}"/>
        ${portrait(10853, 1020, 135, 7)}
        <rect x="1020" y="327" width="168" height="168" fill="${paper}"/>
        ${portrait(18873, 1020, 327, 7)}`;
  }
}

function PunkLabel({ id }: { id: number }) {
  const { data } = getCatalogue();
  const total = tokenAttributes(data, id).length;
  const count = total === 1 ? "1 trait" : `${total} traits`;
  // Number, type and trait count only. The full trait list lives in the image
  // alt text and page metadata.
  return (
    <div style={{ display: "flex", flexDirection: "column", fontSize: 41, letterSpacing: -1 }}>
      <div style={{ fontSize: 144, letterSpacing: -7, lineHeight: 1, marginBottom: 18 }}>{`#${id}`}</div>
      <div>{total ? `${tokenType(data, id)} · ${count}` : `${tokenType(data, id)} · no traits`}</div>
    </div>
  );
}

export async function renderSocialCard(card: SocialCard) {
  const cover = typeof card === "number" ? null : covers[card];
  const bg = cover?.bg ?? paper;
  const fg = cover?.fg ?? ink;
  const button = fg === ink ? ink : amber;
  const label = button === ink ? paper : ink;
  const art = illustration(card);
  const face = await font;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">${art}</svg>`;
  return new ImageResponse(
    <div style={{ ...cardSize, display: "flex", background: bg, color: fg, fontFamily: "Hanken", fontWeight: 800 }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Inline data for ImageResponse, no browser or network. */}
      <img alt="" {...cardSize} src={`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`} style={{ position: "absolute", top: 0, left: 0 }} />
      <div style={{ position: "absolute", top: 62, left: 60, display: "flex", alignItems: "center", fontSize: 42, letterSpacing: -2 }}>
        <BrandMark size={72} />
        <span style={{ marginLeft: 16 }}>xPunksOnchain</span>
      </div>
      <div style={{ position: "absolute", left: 60, top: 156, height: 296, display: "flex", alignItems: "center" }}>
        {typeof card === "number" ? <PunkLabel id={card} /> : (
          <div style={{ display: "flex", flexDirection: "column", fontSize: covers[card].size, lineHeight: 0.96, letterSpacing: -5 }}>
            {covers[card].text.map((line) => <div key={line}>{line}</div>)}
          </div>
        )}
      </div>
      <div style={{ display: "flex", position: "absolute", top: 484, left: 60, height: 84, alignItems: "center", background: button, color: label, fontSize: 36, letterSpacing: -1, padding: "0 30px" }}>
        {cover?.cta ?? "See every layer"}
        <svg width={36} height={30} viewBox="0 0 12 10" style={{ marginLeft: 28 }}>
          <path fill={button === ink ? amber : ink} d="M6 0H8V2H10V4H12V6H10V8H8V10H6V8H8V6H0V4H8V2H6Z" />
        </svg>
      </div>
    </div>,
    {
      ...cardSize,
      fonts: [{ name: "Hanken", data: face, weight: 800 }],
      headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=2592000" },
    },
  );
}
