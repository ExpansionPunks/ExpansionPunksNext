import type { CSSProperties } from "react";

type LayerImageProps = { file: string; k: 1 | 2 | 3 | 4 | 5 | 6 | 8 | 20; alt?: string; ground?: "amber" | "faint" };

/** One isolated trait layer, exactly as RendererV2 stores it, on the punk's amber. */
export function LayerImage({ file, k, alt = "", ground = "amber" }: LayerImageProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 24x24 sources; the optimiser would only smooth them
    <img
      className="cat-px"
      data-ground={ground}
      src={`/collection/layers/${file}`}
      width={24 * k}
      height={24 * k}
      alt={alt}
      loading="lazy"
      style={{ "--k": k } as CSSProperties}
    />
  );
}
