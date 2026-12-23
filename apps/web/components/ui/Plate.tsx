import type { ReactNode } from "react";
import { PunkImage, type PunkScale } from "@/components/ui/PunkImage";

type PlateProps = {
  tokenId: number;
  scale: PunkScale;
  /** One line under the plate, e.g. "ExpansionPunk #12238, 2021. 24 x 24 pixels." */
  caption?: ReactNode;
  /** Set the plate on the mat colour, for pages where it needs a frame. */
  mat?: boolean;
  priority?: boolean;
  /** Describe the punk when the caption does not; otherwise the caption stands in for it. */
  alt?: string;
};

export function Plate({ tokenId, scale, caption, mat = false, priority, alt }: PlateProps) {
  return (
    <figure className={mat ? "plate plate-mat" : "plate"}>
      <PunkImage tokenId={tokenId} scale={scale} priority={priority} alt={alt ?? (caption ? "" : undefined)} />
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}
