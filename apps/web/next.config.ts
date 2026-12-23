import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=()" },
];

// Browser caching for files in public/. Netlify serves those from its CDN and
// ignores this list, so scripts/public/templates/netlify.toml must carry the same
// rules as [[headers]]. `/_next/static` is content-hashed and already immutable.
const IMMUTABLE = "public, max-age=31536000, immutable";
// Derived from fixed art, but the file name is not content-hashed: serve the cached
// copy at once and check for a new one in the background.
const STABLE = "public, max-age=86400, stale-while-revalidate=2592000";
// Read by code that may change shape between deploys, or replaced at launch
// (the provisional reward preview): always revalidate, which costs a 304.
const REVALIDATE = "public, max-age=0, must-revalidate";

const publicCachePolicy: ReadonlyArray<{ source: string; value: string }> = [
  { source: "/punks/:file*", value: IMMUTABLE },
  { source: "/collection/layers/:file*", value: IMMUTABLE },
  { source: "/collection/atlas-12.webp", value: STABLE },
  { source: "/collection/atlas-24.png", value: STABLE },
  { source: "/collection/catalogue.json", value: REVALIDATE },
  { source: "/collection/provenance/:file*", value: REVALIDATE },
  { source: "/rewards-preview/:file*", value: REVALIDATE },
  { source: "/rewards/:file*", value: REVALIDATE },
  { source: "/inventory/:file*", value: REVALIDATE },
];

const nextConfig: NextConfig = {
  // NEXT_DIST_DIR lets a second dev server or an isolated build use its own output folder.
  distDir: process.env.NEXT_DIST_DIR || (process.env.NODE_ENV === "development" ? ".next-dev" : ".next"),
  images: {
    unoptimized: true,
    qualities: [75, 100],
  },
  // Temporary (307) until launch, so a browser never caches a route we might still move.
  async redirects() {
    return [
      { source: "/opengraph-image.png", destination: "/social/home.png", permanent: false },
      { source: "/holder", destination: "/migrate", permanent: false },
      { source: "/holders", destination: "/migrate", permanent: false },
      { source: "/story", destination: "/project", permanent: false },
      { source: "/xips", destination: "/migration", permanent: false },
      { source: "/verify", destination: "/collection", permanent: false },
      { source: "/verify/:id(\\d{5})", destination: "/punk/:id", permanent: false },
      { source: "/migration/verify", destination: "/collection", permanent: false },
      { source: "/migration/verify/:id", destination: "/punk/:id", permanent: false },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      ...publicCachePolicy.map(({ source, value }) => ({ source, headers: [{ key: "Cache-Control", value }] })),
    ];
  },
};

export default nextConfig;
