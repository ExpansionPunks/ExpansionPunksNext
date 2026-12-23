"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

/** Query value the migration app adds to punk links, so the punk page can send the holder back there. */
export const FROM_MINE = "mine";

function BackLinkInner() {
  const router = useRouter();
  const fromMine = useSearchParams().get("from") === FROM_MINE;
  if (!fromMine) return <Link href="/collection">← Collection</Link>;

  return (
    <Link
      href="/migrate"
      onClick={(event) => {
        // Only the migration app links here with ?from=mine, so the previous entry is that app. Going back keeps
        // its wallet and view; the href covers a link opened in a fresh tab.
        if (window.history.length > 1) {
          event.preventDefault();
          router.back();
        }
      }}
    >
      ← Your punks
    </Link>
  );
}

/** "← Collection", or "← Your punks" when the holder came from the migration app. */
export function PunkBackLink() {
  return (
    <Suspense fallback={<Link href="/collection">← Collection</Link>}>
      <BackLinkInner />
    </Suspense>
  );
}
