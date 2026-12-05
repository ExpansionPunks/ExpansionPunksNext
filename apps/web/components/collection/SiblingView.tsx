"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { cryptoPunkSrc, cryptoPunkUrl } from "@/lib/cryptopunks";
import { PIXELS, decodeMask, loadImagePixels, markDifference } from "@/lib/pixels";
import { punkSrc } from "@/lib/site-data";
import { GRID, TOKEN_MIN, formatCount } from "./catalogue";
import { PixelCanvas } from "./PixelCanvas";

/** [CryptoPunk id, differing pixels, 576-bit mask as base64]. */
type Sibling = [number, number, string];
type Shard = { metric: string; tokens: Record<string, Sibling[]> };

function useSiblings(tokenId: number) {
  const shardIndex = Math.floor((tokenId - TOKEN_MIN) / GRID);
  const [siblings, setSiblings] = useState<Sibling[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`/collection/siblings/${String(shardIndex).padStart(2, "0")}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<Shard>;
      })
      .then((shard) => live && setSiblings(shard.tokens[String(tokenId)] ?? []))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [shardIndex, tokenId]);
  return { siblings, failed };
}

/** Pixels of one static image, keyed by its src so a new src never shows the previous image. */
function useImagePixels(src: string | null) {
  const [loaded, setLoaded] = useState<{ src: string; data: ImageData | null } | null>(null);
  useEffect(() => {
    if (!src) return;
    let live = true;
    loadImagePixels(src).then(
      (data) => live && setLoaded({ src, data }),
      (error) => {
        console.error(`Loading ${src} failed`, error);
        if (live) setLoaded({ src, data: null });
      },
    );
    return () => {
      live = false;
    };
  }, [src]);
  const current = loaded && loaded.src === src ? loaded : null;
  return { data: current?.data ?? null, failed: current !== null && current.data === null };
}

function usePixels(src: string | null) {
  return useImagePixels(src).data;
}

function TieSwitch({ siblings, chosen, onChoose }: { siblings: Sibling[]; chosen: number; onChoose: (i: number) => void }) {
  if (siblings.length < 2) return null;
  return (
    <div className="cat-switch cat-tie-switch" role="group" aria-label="Sibling">
      {siblings.map(([id], index) => (
        <button key={id} type="button" aria-pressed={index === chosen} onClick={() => onChoose(index)}>
          #{id}
        </button>
      ))}
    </div>
  );
}

/** The ExpansionPunk, its closest CryptoPunk, and the pixels where they differ, side by side. */
export function SiblingSection({ tokenId }: { tokenId: number }) {
  const { siblings, failed } = useSiblings(tokenId);
  const [chosen, setChosen] = useState(0);
  const sibling = siblings?.[chosen];
  const punk = usePixels(punkSrc(tokenId));
  // Read from the CryptopunksData contract at build time; may be absent if that read failed.
  const { data: cryptoPunk, failed: cryptoPunkMissing } = useImagePixels(sibling ? cryptoPunkSrc(sibling[0]) : null);
  const mask = useMemo(() => (sibling ? decodeMask(sibling[2]) : null), [sibling]);
  const difference = useMemo(() => (punk && mask ? markDifference(punk, mask) : null), [punk, mask]);

  if (failed) return <p className="secondary">The sibling data did not load. Reload the page to try again.</p>;
  if (!siblings || !sibling) return <p className="secondary">Finding the sibling…</p>;
  const [id, distance] = sibling;
  const share = (((PIXELS - distance) / PIXELS) * 100).toFixed(1);
  const panel = { "--k": 10 } as CSSProperties;

  return (
    <div className="cat-sibling">
      <TieSwitch siblings={siblings} chosen={chosen} onChoose={setChosen} />
      <div className="cat-sibling-tiles">
        <figure className="cat-sibling-tile">
          <div className="cat-stack" style={panel}>
            <PixelCanvas data={punk} label={`ExpansionPunk #${tokenId}`} />
          </div>
          <figcaption className="small secondary">ExpansionPunk #{tokenId}</figcaption>
        </figure>
        <figure className="cat-sibling-tile">
          <div className="cat-stack" style={panel}>
            {cryptoPunkMissing ? (
              <a className="cat-sibling-missing small" href={cryptoPunkUrl(id)} rel="noreferrer" target="_blank">
                View on cryptopunks.app ↗
              </a>
            ) : (
              <PixelCanvas data={cryptoPunk} ground="cryptopunk" label={`CryptoPunk #${id}`} />
            )}
          </div>
          <figcaption className="small secondary">CryptoPunk #{id}</figcaption>
        </figure>
        <figure className="cat-sibling-tile">
          <div className="cat-stack" style={panel}>
            <PixelCanvas data={difference} label={`The ${distance} pixels where the two differ, in pink`} />
          </div>
          <figcaption className="small secondary">Where they differ</figcaption>
        </figure>
      </div>
      <p className="cat-sibling-lead">
        {siblings.length > 1 ? `${siblings.length} CryptoPunks tie as the closest to #${tokenId}. ` : null}
        <a href={cryptoPunkUrl(id)} rel="noreferrer" target="_blank">
          CryptoPunk #{id} ↗
        </a>{" "}
        differs from #{tokenId} in <span className="num">{formatCount(distance)}</span> of 576 pixels, so{" "}
        <span className="num">{share}%</span> of the two images is identical.
      </p>
      <p className="small secondary">
        CryptoPunk images are read from the CryptoPunks data contract on Ethereum and shown here for comparison
        only. CryptoPunks © The Infinite NODE Foundation.
      </p>
    </div>
  );
}
