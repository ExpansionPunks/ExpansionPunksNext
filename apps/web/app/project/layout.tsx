import { Newsreader } from "next/font/google";
import type { ReactNode } from "react";

// Long-form prose face, loaded on /project only. Use it through `.prose-serif`.
// No preload: every page links to /project, and the router's prefetch carries a
// layout's font preloads, so preloading put ~280 KB of serif on every first visit.
const prose = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
  variable: "--font-prose",
  display: "swap",
  preload: false,
});

export default function ProjectLayout({ children }: { children: ReactNode }) {
  return <div className={prose.variable}>{children}</div>;
}
