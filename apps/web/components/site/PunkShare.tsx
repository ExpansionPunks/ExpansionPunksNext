"use client";

import { useEffect, useState } from "react";
import { isTokenId } from "@/components/collection/catalogue";
import { punkShare } from "@/lib/punk-share";
import styles from "./PunkShare.module.css";

type Props = { origin: string } & (
  | { tokenId: number }
  | { migrated: readonly bigint[] }
);

export function PunkShare(props: Props) {
  const [picked, setPicked] = useState<number>();
  const ids = "migrated" in props ? props.migrated.map(Number).filter(isTokenId) : [props.tokenId];
  if (!ids.length) return null;
  const id = picked !== undefined && ids.includes(picked) ? picked : ids[0];
  const { url, intent } = punkShare(props.origin, id, "migrated" in props ? "receipt" : "record");

  return (
    <div className={styles.row} role="group" aria-label={`Share ExpansionPunk #${id}`}>
      {ids.length > 1 ? (
        <select aria-label="Punk to share" value={id} onChange={(event) => setPicked(Number(event.target.value))}>
          {ids.map((value) => <option key={value} value={value}>#{value}</option>)}
        </select>
      ) : null}
      <a href={intent} target="_blank" rel="noopener noreferrer">
        Share on X <span aria-hidden="true">↗</span>
      </a>
      <CopyLink key={url} url={url} />
    </div>
  );
}

function CopyLink({ url }: { url: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("idle"), 2400);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("manual");
    }
  }

  return (
    <>
      <button className="btn-text" type="button" onClick={copy} aria-live="polite">
        {state === "copied" ? "Link copied" : "Copy link"}
      </button>
      {state === "manual" ? (
        <label className={styles.manual}>
          Copy this link
          <input value={url} readOnly onFocus={(event) => event.target.select()} />
        </label>
      ) : null}
    </>
  );
}
