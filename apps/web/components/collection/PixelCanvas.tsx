"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { SIZE } from "@/lib/pixels";

type PixelCanvasProps = {
  data: ImageData | null;
  /** Tile scale, as on LayerImage. Omit inside a .cat-stack, which sizes its children. */
  k?: number;
  label?: string;
  /** What shows through transparent pixels: the ExpansionPunks amber or the CryptoPunks blue. */
  ground?: "amber" | "cryptopunk";
};

/** A 24x24 image drawn from raw pixels. */
export function PixelCanvas({ data, k, label, ground = "amber" }: PixelCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, SIZE, SIZE);
    if (data) ctx.putImageData(data, 0, 0);
  }, [data]);

  return (
    <canvas
      ref={ref}
      width={SIZE}
      height={SIZE}
      className={k ? "cat-px cat-canvas" : "cat-canvas"}
      style={k ? ({ "--k": k } as CSSProperties) : undefined}
      role={label ? "img" : undefined}
      aria-label={label}
      data-ground={ground}
      data-loading={!data}
    />
  );
}
