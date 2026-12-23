import { renderSocialCard } from "@/components/site/SocialCard";
import { pages, parseCard } from "@/lib/social-meta";

// Build the five editorial cards once. Each of the 10,000 permanent portraits
// is rendered on first share and cached. No RPC, wallet or IPFS reads.
export const dynamic = "force-static";

export function generateStaticParams() {
  return pages.map((page) => ({ card: `${page}.png` }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ card: string }> }) {
  const card = parseCard((await params).card);
  if (card === null) return new Response("Unknown card", { status: 404 });
  return renderSocialCard(card);
}
