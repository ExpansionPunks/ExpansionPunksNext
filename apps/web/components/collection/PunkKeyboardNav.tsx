"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Enables Left/Right arrow keys to step between adjacent punk records. */
export function PunkKeyboardNav({ previous, next }: { previous: number; next: number }) {
  const router = useRouter();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        router.push(`/punk/${previous}`);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        router.push(`/punk/${next}`);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router, previous, next]);

  return null;
}
