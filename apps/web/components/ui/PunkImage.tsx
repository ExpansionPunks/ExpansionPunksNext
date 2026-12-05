import Image from "next/image";
import type { CSSProperties } from "react";
import { punkSrc } from "@/lib/site-data";

/** Device pixels per art pixel at 1x. The art is 24x24, so the rendered size is 24 * scale CSS px. */
export type PunkScale =
  | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12
  | 13 | 14 | 15 | 16 | 18 | 20 | 24 | 30;

type PunkImageProps = {
  tokenId: number;
  /** Largest size, in multiples of 24px. Shrinks by whole steps when the container is narrower. */
  scale: PunkScale;
  /** Defaults to "ExpansionPunk #id". Pass "" when a caption already names the punk. */
  alt?: string;
  priority?: boolean;
  className?: string;
};

/**
 * The only way the site draws a punk. Always on its own amber ground, always at a
 * whole multiple of the 24px source, snapped to device pixels (see globals.css,
 * `.punk-image`).
 */
export function PunkImage({ tokenId, scale, alt, priority = false, className }: PunkImageProps) {
  const size = 24 * scale;

  return (
    <Image
      className={className ? `punk-image ${className}` : "punk-image"}
      src={punkSrc(tokenId)}
      width={size}
      height={size}
      unoptimized
      priority={priority}
      alt={alt ?? `ExpansionPunk #${tokenId}`}
      style={{ "--k": scale } as CSSProperties}
    />
  );
}
