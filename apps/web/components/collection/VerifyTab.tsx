"use client";

import { useEffect, useMemo, useState } from "react";
import { markDifference } from "@/lib/pixels";
import { TOLERANCE, getVerifyClient, ipfsProxyPath, rendererAbi, verifyTarget } from "@/lib/verify-config";
import { PixelCanvas } from "./PixelCanvas";
import {
  VERDICT,
  diffImages,
  loadRawBitmap,
  rasterizeSvgExact,
  sampleTo24,
  type Classification,
} from "./PunkVerifier";
import { StageList } from "./StageList";

type Check = { numDiff: number; maxDelta: number; mask: boolean[]; classification: Classification };

/**
 * The same check as the Verification section: the renderer contract's SVG,
 * composited exactly, against the original IPFS image, all 576 pixels.
 */
export function VerifyTab({ tokenId }: { tokenId: number }) {
  const [attempt, setAttempt] = useState(0);
  // Results carry the run they came from, so a retry or a new punk never shows stale pixels.
  const run = `${tokenId}:${attempt}`;
  const [results, setResults] = useState<{
    run: string;
    original?: ImageData;
    onchain?: ImageData;
    failed?: "contract" | "ipfs";
  }>({ run: "" });
  const current = results.run === run ? results : { run };
  const original = current.original ?? null;
  const onchain = current.onchain ?? null;
  const failed = current.failed ?? null;

  useEffect(() => {
    if (!verifyTarget) return;
    const target = verifyTarget;
    let live = true;
    const key = `${tokenId}:${attempt}`;
    const merge = (patch: { original?: ImageData; onchain?: ImageData; failed?: "contract" | "ipfs" }) =>
      live && setResults((prev) => ({ ...(prev.run === key ? prev : {}), ...patch, run: key }));
    loadRawBitmap(ipfsProxyPath(tokenId))
      .then((bitmap) => merge({ original: sampleTo24(bitmap) }))
      .catch((error) => {
        console.error(`IPFS original of #${tokenId} failed`, error);
        merge({ failed: "ipfs" });
      });
    getVerifyClient(target)
      .then((client) =>
        client.readContract({
          address: target.renderer,
          abi: rendererAbi,
          functionName: "renderSVGWithBackground",
          args: [BigInt(tokenId)],
        }),
      )
      .then((svg) => merge({ onchain: rasterizeSvgExact(svg as string) }))
      .catch((error) => {
        console.error(`Renderer read for #${tokenId} failed`, error);
        merge({ failed: "contract" });
      });
    return () => {
      live = false;
    };
  }, [tokenId, attempt]);

  const check = useMemo<Check | null>(() => {
    if (!original || !onchain) return null;
    const { numDiff, maxDelta, mask } = diffImages(original, onchain);
    const classification: Classification = numDiff === 0 ? "exact" : maxDelta <= TOLERANCE ? "rounding" : "structural";
    return { numDiff, maxDelta, mask, classification };
  }, [original, onchain]);

  const difference = useMemo(() => (check && onchain ? markDifference(onchain, check.mask) : null), [check, onchain]);

  if (!verifyTarget) return <p className="secondary">No renderer contract is configured for this build.</p>;
  const network = verifyTarget.chain.id === 1 ? "Ethereum" : verifyTarget.chain.name;
  const verdict = check ? VERDICT[check.classification] : null;

  return (
    <StageList
      key={tokenId}
      initial="onchain"
      hint="Hover a row to see it on the big image, click to keep it there"
      items={[
        {
          key: "original",
          label: "Original",
          detail: failed === "ipfs" ? "IPFS didn't answer" : "The 2021 image on IPFS",
          thumb: <PixelCanvas data={original} k={2} />,
          stage: <PixelCanvas data={original} label={`Original IPFS image of #${tokenId}`} />,
        },
        {
          key: "onchain",
          label: "Onchain",
          detail: failed === "contract" ? "The contract didn't answer" : `Drawn by the renderer contract on ${network}`,
          thumb: <PixelCanvas data={onchain} k={2} />,
          stage: <PixelCanvas data={onchain} label={`Onchain render of #${tokenId}`} />,
        },
        {
          key: "difference",
          label: check
            ? check.numDiff === 0
              ? "No pixel differs"
              : `${check.numDiff} ${check.numDiff === 1 ? "pixel differs" : "pixels differ"}`
            : "Difference",
          detail: check && check.numDiff > 0 ? `By at most ${check.maxDelta} ${check.maxDelta === 1 ? "level" : "levels"} per channel` : undefined,
          thumb: <PixelCanvas data={difference} k={2} />,
          stage: <PixelCanvas data={difference} label="Pixels that differ, in pink" />,
        },
      ]}
    >
      {failed ? (
        <p role="alert">
          The check didn&apos;t finish.{" "}
          <button type="button" className="cat-link-button" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      ) : !verdict ? (
        <p aria-live="polite">Reading the contract and the IPFS original…</p>
      ) : (
        <p className="cat-sibling-lead" aria-live="polite">
          <strong>{verdict.label}.</strong> {verdict.blurb.replace(" The colour pairs below show them.", " Row 3 shows them in pink.")}
        </p>
      )}
      <p>
        Checked in your browser just now: the contract&apos;s SVG is composited pixel by pixel and compared with the
        original, all 576 pixels.
      </p>
    </StageList>
  );
}
