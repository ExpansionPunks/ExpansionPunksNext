import Link from "next/link";
import type { CSSProperties } from "react";
import { tokenPosition } from "./catalogue";

type SpriteTileProps = { tokenId: number; k?: 1 | 2 | 3 | 4; href?: string };

/**
 * A punk cut from the 2400 x 2400 atlas, for strips of many small punks: one
 * image request for the whole page instead of one per punk. Same integer
 * scaling and device-pixel snapping as PunkImage (see catalogue.css).
 */
export function SpriteTile({ tokenId, k = 2, href }: SpriteTileProps) {
  const { row, col } = tokenPosition(tokenId);
  const style = { "--k": k, "--row": row, "--col": col } as CSSProperties;
  const tile = <span className="cat-sprite" style={style} role="img" aria-label={`ExpansionPunk #${tokenId}`} />;
  return href ? (
    <Link className="cat-sprite-link" href={href} title={`#${tokenId}`}>
      {tile}
    </Link>
  ) : (
    tile
  );
}
