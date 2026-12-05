"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ATLAS_12_URL, ATLAS_24_URL, GRID, TOKEN_MIN, tokenPosition } from "./catalogue";

/** "fit" sizes the whole slab to the column; a number is k, true pixels at 24k CSS px per punk. */
export type MapLevel = "fit" | 1 | 2 | 3 | 4 | 8;

export type FocusRequest = { id: number; nonce: number };

type MapCanvasProps = {
  level: MapLevel;
  /** 1 = match. null = nothing filtered. */
  matches: Uint8Array | null;
  selected: number | null;
  focus: FocusRequest | null;
  onPick: (id: number) => void;
  onHover: (id: number | null) => void;
  onOpen: (id: number) => void;
};

const PAPER = "#f6f3ec";
const INK = "#141414";
const AMBER = "#ffbf00";
const DIM_ALPHA = 224; // non-matches keep about 12% of their colour
const PULSE_MS = 700;

type Geometry = { dpr: number; tileDev: number; tileCss: number; plane: number; width: number; height: number };

function geometryFor(level: MapLevel, available: number, viewportHeight: number): Geometry {
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  // Reserve space for sticky header, compact collection bar, zoom bar & footer line so the map fits in 100vh on desktop.
  const desktop = typeof window === "undefined" ? true : window.innerWidth > 960;
  const maxHeight = desktop ? Math.max(320, viewportHeight - 236) : Math.max(320, Math.round(viewportHeight * 0.72));
  const fitLimit = desktop ? Math.min(available, maxHeight) : available;
  // Each art pixel must cover a whole number of device pixels, or columns render unevenly at 125%/150%.
  const tileDev =
    level === "fit"
      ? Math.max(3, Math.min(Math.floor(12 * dpr), Math.floor((fitLimit * dpr) / GRID)))
      : 24 * Math.max(1, Math.floor(level * dpr));
  const tileCss = tileDev / dpr;
  const plane = tileCss * GRID;
  const width = Math.min(plane, available);
  const height = level === "fit" ? plane : Math.min(plane, maxHeight);
  return { dpr, tileDev, tileCss, plane, width, height };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`could not load ${src}`));
    image.src = src;
  });
}

function dimMask(matches: Uint8Array | null) {
  if (!matches || matches.every((m) => m === 1)) return null;
  const canvas = document.createElement("canvas");
  canvas.width = GRID;
  canvas.height = GRID;
  const ctx = canvas.getContext("2d")!;
  const pixels = ctx.createImageData(GRID, GRID);
  for (let t = 0; t < matches.length; t++) {
    if (matches[t]) continue;
    pixels.data.set([246, 243, 236, DIM_ALPHA], t * 4);
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

export function MapCanvas({ level, matches, selected, focus, onPick, onHover, onOpen }: MapCanvasProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [available, setAvailable] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(800);
  const [atlas12, setAtlas12] = useState<HTMLImageElement | null>(null);
  const [atlas24, setAtlas24] = useState<HTMLImageElement | null>(null);
  const geometry = available ? geometryFor(level, available, viewportHeight) : null;

  const state = useRef({ geometry, selected, hover: null as number | null, mask: null as HTMLCanvasElement | null, pulse: null as { id: number; start: number } | null });
  useLayoutEffect(() => {
    state.current.geometry = geometry;
    state.current.selected = selected;
  });

  const needs24 = geometry ? geometry.tileDev > 12 : false;

  useEffect(() => {
    let live = true;
    loadImage(ATLAS_12_URL).then((image) => live && setAtlas12(image), () => undefined);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!needs24 || atlas24) return;
    let live = true;
    loadImage(ATLAS_24_URL).then((image) => live && setAtlas24(image), () => undefined);
    return () => {
      live = false;
    };
  }, [needs24, atlas24]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const sync = () => {
      setAvailable(Math.floor(frame.getBoundingClientRect().width));
      setViewportHeight(window.innerHeight);
    };
    const observer = new ResizeObserver(sync);
    observer.observe(frame);
    window.addEventListener("resize", sync);
    sync();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, []);

  const draw = useCallback(() => {
    const { geometry: g, selected: chosen, hover, mask, pulse } = state.current;
    const viewport = viewportRef.current;
    const canvas = canvasRef.current;
    if (!g || !viewport || !canvas) return;

    const cssWidth = viewport.clientWidth;
    const cssHeight = viewport.clientHeight;
    const width = Math.round(cssWidth * g.dpr);
    const height = Math.round(cssHeight * g.dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const sx = Math.round(viewport.scrollLeft * g.dpr);
    const sy = Math.round(viewport.scrollTop * g.dpr);
    const t = g.tileDev;
    const c0 = Math.max(0, Math.floor(sx / t));
    const r0 = Math.max(0, Math.floor(sy / t));
    const c1 = Math.min(GRID, Math.ceil((sx + width) / t));
    const r1 = Math.min(GRID, Math.ceil((sy + height) / t));
    const dx = c0 * t - sx;
    const dy = r0 * t - sy;
    const dw = (c1 - c0) * t;
    const dh = (r1 - r0) * t;

    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = AMBER;
    ctx.fillRect(dx, dy, dw, dh);

    const source = t <= 12 ? (atlas12 ?? atlas24) : (atlas24 ?? atlas12);
    if (source) {
      const s = source === atlas12 ? 12 : 24;
      ctx.imageSmoothingEnabled = t % s !== 0;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, c0 * s, r0 * s, (c1 - c0) * s, (r1 - r0) * s, dx, dy, dw, dh);
    }
    if (mask) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(mask, c0, r0, c1 - c0, r1 - r0, dx, dy, dw, dh);
    }

    const outline = (id: number, line: number, grow = 0, alpha = 1) => {
      const { row, col } = tokenPosition(id);
      ctx.globalAlpha = alpha;
      ctx.lineWidth = line;
      ctx.strokeStyle = INK;
      ctx.strokeRect(col * t - sx - grow + line / 2, row * t - sy - grow + line / 2, t + grow * 2 - line, t + grow * 2 - line);
      ctx.globalAlpha = 1;
    };
    const line = Math.max(2, Math.round(2 * g.dpr));
    if (hover !== null && hover !== chosen) outline(hover, Math.max(1, Math.round(g.dpr)), 0, 0.7);
    if (chosen !== null) outline(chosen, line);
    if (pulse) {
      const progress = (performance.now() - pulse.start) / PULSE_MS;
      if (progress < 1) outline(pulse.id, line, Math.round((1 - progress) * Math.max(t, 24 * g.dpr)), 1 - progress);
    }
  }, [atlas12, atlas24]);

  const frame = useRef(0);
  const schedule = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => {
    state.current.mask = dimMask(matches);
    schedule();
  }, [matches, schedule]);

  useEffect(schedule, [schedule, selected, geometry?.tileDev, geometry?.width, geometry?.height]);

  // Keep the selected punk (or the middle of the view) in place across zoom changes.
  const anchor = useRef<{ x: number; y: number } | null>(null);
  const previousTile = useRef<number | null>(null);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!geometry || !viewport) return;
    if (previousTile.current !== null && previousTile.current !== geometry.tileCss && anchor.current) {
      viewport.scrollLeft = anchor.current.x * geometry.tileCss - viewport.clientWidth / 2;
      viewport.scrollTop = anchor.current.y * geometry.tileCss - viewport.clientHeight / 2;
    }
    previousTile.current = geometry.tileCss;
  }, [geometry]);

  const rememberAnchor = useCallback(() => {
    const viewport = viewportRef.current;
    const g = state.current.geometry;
    if (!viewport || !g) return;
    const chosen = state.current.selected;
    if (chosen !== null) {
      const { row, col } = tokenPosition(chosen);
      anchor.current = { x: col + 0.5, y: row + 0.5 };
    } else {
      anchor.current = {
        x: (viewport.scrollLeft + viewport.clientWidth / 2) / g.tileCss,
        y: (viewport.scrollTop + viewport.clientHeight / 2) / g.tileCss,
      };
    }
  }, []);
  useLayoutEffect(rememberAnchor, [level, rememberAnchor]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const g = state.current.geometry;
    if (!focus || !viewport || !g) return;
    const { row, col } = tokenPosition(focus.id);
    viewport.scrollTo({
      left: (col + 0.5) * g.tileCss - viewport.clientWidth / 2,
      top: (row + 0.5) * g.tileCss - viewport.clientHeight / 2,
    });
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (g.height >= g.plane) {
      const rect = viewport.getBoundingClientRect();
      const tileTop = rect.top + row * g.tileCss;
      if (tileTop < 0 || tileTop > window.innerHeight - g.tileCss) {
        window.scrollBy({ top: tileTop - window.innerHeight / 2, behavior: still ? "auto" : "smooth" });
      }
    }
    // The selection outline already marks the punk; the pulse is only emphasis.
    if (still) {
      draw();
      return;
    }
    const start = performance.now();
    state.current.pulse = { id: focus.id, start };
    let raf = 0;
    const tick = () => {
      if (performance.now() - start >= PULSE_MS) state.current.pulse = null;
      draw();
      if (state.current.pulse) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [focus, draw]);

  const idAt = (clientX: number, clientY: number) => {
    const viewport = viewportRef.current;
    const g = state.current.geometry;
    if (!viewport || !g) return null;
    const rect = viewport.getBoundingClientRect();
    const col = Math.floor((clientX - rect.left + viewport.scrollLeft) / g.tileCss);
    const row = Math.floor((clientY - rect.top + viewport.scrollTop) / g.tileCss);
    if (col < 0 || row < 0 || col >= GRID || row >= GRID) return null;
    return TOKEN_MIN + row * GRID + col;
  };

  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean; isMouse: boolean } | null>(null);

  const onPointerDown = (event: React.PointerEvent) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    if (event.pointerType === "mouse") {
      if (event.button !== 0) return;
      drag.current = {
        x: event.clientX,
        y: event.clientY,
        left: viewport.scrollLeft,
        top: viewport.scrollTop,
        moved: false,
        isMouse: true,
      };
      (event.target as Element).setPointerCapture(event.pointerId);
      return;
    }
    // Track touch origin so panning/scrolling never triggers an accidental punk pick on lift.
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
      moved: false,
      isMouse: false,
    };
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const d = drag.current;
    if (d) {
      const moveX = event.clientX - d.x;
      const moveY = event.clientY - d.y;
      const threshold = d.isMouse ? 4 : 8;
      if (!d.moved && Math.hypot(moveX, moveY) > threshold) d.moved = true;
      if (d.isMouse && d.moved) {
        viewportRef.current!.scrollLeft = d.left - moveX;
        viewportRef.current!.scrollTop = d.top - moveY;
        return;
      }
      if (!d.isMouse) return;
    }
    const id = idAt(event.clientX, event.clientY);
    if (id !== state.current.hover) {
      state.current.hover = id;
      onHover(id);
      schedule();
    }
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    const viewport = viewportRef.current;
    if (d) {
      const scrolled =
        viewport && (Math.abs(viewport.scrollLeft - d.left) > 4 || Math.abs(viewport.scrollTop - d.top) > 4);
      if (d.moved || scrolled) return;
    }
    const id = idAt(event.clientX, event.clientY);
    if (id !== null) onPick(id);
  };

  const onPointerLeave = () => {
    state.current.hover = null;
    onHover(null);
    schedule();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -GRID, ArrowDown: GRID };
    if (event.key === "Enter" && selected !== null) {
      onOpen(selected);
      return;
    }
    if (!(event.key in step)) return;
    event.preventDefault();
    const next = Math.min(TOKEN_MIN + GRID * GRID - 1, Math.max(TOKEN_MIN, (selected ?? TOKEN_MIN) + step[event.key]));
    onPick(next);
    const viewport = viewportRef.current;
    const g = state.current.geometry;
    if (viewport && g) {
      const { row, col } = tokenPosition(next);
      const left = col * g.tileCss;
      const top = row * g.tileCss;
      if (left < viewport.scrollLeft || left + g.tileCss > viewport.scrollLeft + viewport.clientWidth) {
        viewport.scrollLeft = left - viewport.clientWidth / 2;
      }
      if (top < viewport.scrollTop || top + g.tileCss > viewport.scrollTop + viewport.clientHeight) {
        viewport.scrollTop = top - viewport.clientHeight / 2;
      }
    }
  };

  return (
    <div className="cat-map-frame" ref={frameRef}>
      <div
        className="cat-map-viewport"
        ref={viewportRef}
        onScroll={schedule}
        style={geometry ? { width: geometry.width, height: geometry.height } : { aspectRatio: "1" }}
        data-level={level}
      >
        <div className="cat-map-plane" style={geometry ? { width: geometry.plane, height: geometry.plane } : undefined}>
          <canvas
            ref={canvasRef}
            className="cat-map-canvas"
            tabIndex={0}
            role="img"
            aria-label="Map of all 10,000 ExpansionPunks, 100 by 100 in token order. Arrow keys move the selection, Enter opens its record."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerLeave}
            onKeyDown={onKeyDown}
          />
        </div>
      </div>
    </div>
  );
}
