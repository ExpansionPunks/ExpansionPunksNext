"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { TOKEN_COUNT, TOKEN_MIN } from "./catalogue";

function pickRandomId(excludeId?: number) {
  let id = TOKEN_MIN + Math.floor(Math.random() * TOKEN_COUNT);
  if (excludeId !== undefined && id === excludeId) {
    id = TOKEN_MIN + ((id - TOKEN_MIN + 1) % TOKEN_COUNT);
  }
  return id;
}

/** Real /punk/random redirect without JS or on middle/Cmd-click; instant client pick on primary click. */
export function RandomPunkLink({ excludeId }: { excludeId?: number }) {
  const router = useRouter();
  return (
    <Link
      href="/punk/random"
      prefetch={false}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        router.push(`/punk/${pickRandomId(excludeId)}`);
      }}
    >
      Random
    </Link>
  );
}
