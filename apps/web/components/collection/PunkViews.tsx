"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { getVerifyClient, rendererAbi, verifyTarget } from "@/lib/verify-config";
import { formatCount } from "./catalogue";
import { LayerImage } from "./LayerImage";
import { VerifyTab } from "./VerifyTab";

export type ViewLayer = { file: string; label: string };

const VIEWS = ["image", "layers", "verify", "source"] as const;
type View = (typeof VIEWS)[number];
const LABEL: Record<View, string> = { image: "Image", layers: "Layers", verify: "Verify", source: "Source" };
const AVAILABLE: readonly View[] = VIEWS.filter((view) => (view !== "source" && view !== "verify") || verifyTarget);

type PunkViewsProps = { tokenId: number; layers: ViewLayer[]; image: ReactNode };

/** Image · Layers · Verify · Source. The record links #layers and #source select a view. */
export function PunkViews({ tokenId, layers, image }: PunkViewsProps) {
  const [view, setView] = useState<View>("image");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // No element carries these ids, so the browser does not scroll; on one column
    // the views sit above the record links, so bring them into sight.
    const fromHash = () => {
      const hash = window.location.hash.slice(1);
      if (!(AVAILABLE as readonly string[]).includes(hash)) return;
      setView(hash as View);
      root.current?.scrollIntoView({ block: "nearest" });
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  const choose = (next: View) => {
    setView(next);
    // Keeps the hash in step, so a record link to the same view fires hashchange again.
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, "", next === "image" ? `${pathname}${search}` : `#${next}`);
  };

  return (
    <div className="cat-views" ref={root}>
      <div className="cat-switch" role="group" aria-label="View">
        {AVAILABLE.map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => choose(v)}>
            {LABEL[v]}
          </button>
        ))}
      </div>
      <div>
        {view === "image" ? image : null}
        {view === "layers" ? <LayersView tokenId={tokenId} layers={layers} /> : null}
        {view === "verify" ? <VerifyTab tokenId={tokenId} /> : null}
        {view === "source" ? <SourceView tokenId={tokenId} /> : null}
      </div>
    </div>
  );
}

function LayersView({ tokenId, layers }: { tokenId: number; layers: ViewLayer[] }) {
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const [replayKey, setReplayKey] = useState(0);

  return (
    <figure className="cat-layers">
      <div
        key={replayKey}
        className="cat-stack"
        data-spotlighting={highlighted !== null}
        style={{ "--k": 20 } as CSSProperties}
      >
        {layers.map((layer, index) => (
          // eslint-disable-next-line @next/next/no-img-element -- 24x24 sources, drawn pixelated
          <img
            key={layer.file}
            src={`/collection/layers/${layer.file}`}
            alt=""
            data-dim={highlighted !== null && highlighted !== index}
            data-active={highlighted === index}
            style={{ animationDelay: `${index * 280}ms` }}
          />
        ))}
      </div>
      <figcaption>
        <div className="cat-layers-bar">
          <span className="small secondary">Hover a layer to isolate its pixels</span>
          <button
            type="button"
            className="cat-link-button small"
            onClick={() => {
              setHighlighted(null);
              setReplayKey((n) => n + 1);
            }}
          >
            Replay stack ↻
          </button>
        </div>
        <ol className="cat-layer-list" onMouseLeave={() => setHighlighted(null)}>
          {layers.map((layer, index) => (
            <li
              key={layer.file}
              data-highlighted={highlighted === index}
              tabIndex={0}
              onMouseEnter={() => setHighlighted(index)}
              onFocus={() => setHighlighted(index)}
              onBlur={() => setHighlighted((curr) => (curr === index ? null : curr))}
            >
              <LayerImage file={layer.file} k={2} ground="faint" />
              <span>{layer.label}</span>
              <code className="secondary small">{layer.file}</code>
            </li>
          ))}
        </ol>
        <p>
          #{tokenId} is {layers.length === 1 ? "one layer" : `${layers.length} layers`}, drawn in this order over the
          amber ground. These are the layer images the contract stores, unchanged.
        </p>
      </figcaption>
    </figure>
  );
}

type Source = { svg: string; block: bigint };

function SourceView({ tokenId }: { tokenId: number }) {
  const [source, setSource] = useState<Source | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!verifyTarget) return;
    let live = true;
    (async () => {
      const client = await getVerifyClient(verifyTarget);
      const block = await client.getBlockNumber();
      const svg = (await client.readContract({
        address: verifyTarget.renderer,
        abi: rendererAbi,
        functionName: "renderSVGWithBackground",
        args: [BigInt(tokenId)],
        blockNumber: block,
      })) as string;
      if (live) setSource({ svg, block });
    })().catch((e: unknown) => {
      console.error(`Reading the SVG of punk #${tokenId} failed`, e);
      if (live) setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [tokenId]);

  if (!verifyTarget) return null;
  if (failed) {
    return (
      <p className="cat-source-status" role="alert">
        {`The renderer contract didn't answer, so the SVG of punk #${tokenId} can't be shown right now. Reload to try again.`}
      </p>
    );
  }
  if (!source) return <p className="cat-source-status">Reading the SVG from the renderer contract…</p>;

  const lines = source.svg.replace(/></g, ">\n<").split("\n");
  const rects = lines.filter((line) => line.startsWith("<rect")).length;
  const bytes = new TextEncoder().encode(source.svg).length;

  return (
    <figure className="cat-source">
      <div className="cat-source-head">
        {/* eslint-disable-next-line @next/next/no-img-element -- the contract's own SVG, shown as returned */}
        <img
          className="cat-px"
          src={`data:image/svg+xml;utf8,${encodeURIComponent(source.svg)}`}
          width={96}
          height={96}
          alt={`ExpansionPunk #${tokenId} as drawn by the contract`}
          style={{ "--k": 4 } as CSSProperties}
        />
        <figcaption>
          <p>
            Returned by <code>renderSVGWithBackground({tokenId})</code> on{" "}
            <code className="cat-address">{verifyTarget.renderer}</code>, block{" "}
            <span className="num">{formatCount(Number(source.block))}</span>. {formatCount(bytes)} bytes in{" "}
            {formatCount(rects)} rects.
          </p>
          <button
            type="button"
            className="cat-link-button small"
            onClick={() => {
              void navigator.clipboard?.writeText(source.svg).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            {copied ? "Copied SVG ✓" : "Copy SVG"}
          </button>
        </figcaption>
      </div>
      <pre className="cat-source-code">
        {lines.map((line, index) => {
          const fill = /fill="(#[0-9a-fA-F]{6})"/.exec(line)?.[1];
          const opacity = /fill-opacity="([^"]+)"/.exec(line)?.[1];
          return (
            <span key={index} className="cat-source-line">
              <span
                className="cat-swatch"
                aria-hidden="true"
                style={fill ? { background: fill, opacity: opacity ?? 1 } : { visibility: "hidden" }}
              />
              {line}
            </span>
          );
        })}
      </pre>
    </figure>
  );
}
