import { evidencePublished } from "@/lib/evidence-links";

type EvidenceLinkProps = {
  href: string;
  children: React.ReactNode;
  /** Shown instead of a link before the repo is public. */
  pendingLabel?: string;
};

/**
 * A claim's receipt.
 *
 * Before the repo is public these paths 404, and a dead link under a claim is
 * worse than no link: it looks like evidence while proving nothing. So this
 * renders plain text until publication, and the same component becomes a link
 * afterwards without any copy changing.
 */
export function EvidenceLink({ href, children, pendingLabel }: EvidenceLinkProps) {
  if (!evidencePublished) {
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
