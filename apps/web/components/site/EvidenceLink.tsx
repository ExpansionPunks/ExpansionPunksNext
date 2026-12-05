import { isEvidencePublished } from "@/lib/evidence-links";

type EvidenceLinkProps = {
  href: string;
  children: React.ReactNode;
  /** Shown instead of a link before the repo is public. */
  pendingLabel?: string;
};

/**
 * A claim's receipt.
 *
 * Until a path is public it 404s, and a dead link under a claim is worse than
 * no link: it looks like evidence while proving nothing. So this renders plain
 * text until that path is published (see isEvidencePublished), and the same
 * component becomes a link afterwards without any copy changing.
 */
export function EvidenceLink({ href, children, pendingLabel }: EvidenceLinkProps) {
  if (!isEvidencePublished(href)) {
    return (
      <span className="evidence-pending" title={pendingLabel ?? "Published with the release"}>
        {children}
      </span>
    );
  }

  return (
    <a className="evidence-link" href={href} rel="noreferrer" target="_blank">
      {children}
    </a>
  );
}
