"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { PunkImage } from "@/components/ui/PunkImage";
import { punkSrc } from "@/lib/site-data";

export type HeroPunk = {
  tokenId: number;
  caption: string;
};

/**
 * Interactive Home plate: defaults to #12238 on SSR, with a quiet shuffle control
 * that wipes the next curated punk directly over the current one in 24 pixel rows.
 */
export function HeroPlate({ punks }: { punks: readonly HeroPunk[] }) {
  const [index, setIndex] = useState(0);
  const [previous, setPrevious] = useState<number | null>(null);
  const current = punks[index] ?? punks[0];

  // Preload the tiny 24x24 curated PNGs (~1 KB total) so shuffling is instant.
  useEffect(() => {
    for (const punk of punks.slice(1)) {
      const img = new window.Image();
      img.src = punkSrc(punk.tokenId);
    }
  }, [punks]);

  const next = () => {
    setPrevious(current.tokenId);
    setIndex((i) => (i + 1) % punks.length);
  };

  return (
    <div className="home-hero">
      <Link
        href={`/punk/${current.tokenId}`}
        className="home-hero-link"
        aria-label={`View ExpansionPunk #${current.tokenId}`}
      >
        <figure className="plate">
          <div className="home-hero-stage" style={{ "--k": 20 } as CSSProperties}>
            {previous !== null ? (
              <PunkImage tokenId={previous} scale={20} alt="" className="home-hero-prev" />
            ) : null}
            <PunkImage
              key={current.tokenId}
              tokenId={current.tokenId}
              scale={20}
              priority={index === 0}
              alt=""
              className={previous !== null ? "home-hero-next" : undefined}
            />
            {previous !== null ? (
              <span key={`beam-${current.tokenId}`} className="home-hero-beam" aria-hidden="true" />
            ) : null}
          </div>
          <figcaption>{current.caption}</figcaption>
        </figure>
      </Link>
      <div className="home-hero-tools">
        <button type="button" className="btn-text small secondary home-hero-shuffle" onClick={next}>
          Show another punk <span aria-hidden="true">↻</span>
        </button>
        <span className="small secondary num" aria-live="polite">
          {index + 1} / {punks.length}
        </span>
      </div>
    </div>
  );
}
