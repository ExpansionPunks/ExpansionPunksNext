"use client";

import type { CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { PunkImage, type PunkScale } from "@/components/ui/PunkImage";
import { activeMigrationContracts, onchainMigrationAbi } from "@/lib/migration-contracts";
import { IMMUTABLE, readPolicy } from "@/lib/read-policy";

const JSON_PREFIX = "data:application/json;base64,";

/** The image a migrated token's tokenURI returns, read straight from the contract. */
function useOnchainImage(tokenId: number) {
  const publicClient = usePublicClient({ chainId: activeMigrationContracts.chainId });
  const current = activeMigrationContracts.current;
  return useQuery({
    queryKey: [IMMUTABLE, "tokenURI", activeMigrationContracts.chainId, current, tokenId],
    enabled: Boolean(publicClient && current),
    ...readPolicy.immutable,
    retry: 3,
    queryFn: async () => {
      const uri = await publicClient!.readContract({
        address: current!,
        abi: onchainMigrationAbi,
        functionName: "tokenURI",
        args: [BigInt(tokenId)],
      });
      if (!uri.startsWith(JSON_PREFIX)) throw new Error("Unexpected tokenURI format.");
      const metadata = JSON.parse(atob(uri.slice(JSON_PREFIX.length))) as { image?: unknown };
      if (typeof metadata.image !== "string" || !metadata.image.startsWith("data:image/")) {
        throw new Error("No image in token metadata.");
      }
      return metadata.image;
    },
  });
}

/**
 * Celebratory pixel-row reveal: an amber scan-beam sweeps down 24 rows as the
 * live contract SVG replaces the legacy PNG pixel for pixel.
 */
export function PunkReveal({
  tokenId,
  scale,
  index = 0,
}: {
  tokenId: number;
  scale: PunkScale;
  index?: number;
}) {
  const image = useOnchainImage(tokenId);
  const revealed = Boolean(image.data);
  const delayMs = Math.min(index, 12) * 110;

  return (
    <figure
      className="punk-reveal"
      data-revealed={revealed}
      data-testid={`reveal-${tokenId}`}
      style={{ "--k": scale, "--reveal-delay": `${delayMs}ms` } as CSSProperties}
    >
      <div className="punk-reveal-stack">
        {image.data ? (
          <>
            {/* A data URI from tokenURI; next/image cannot optimise it and must not re-encode it. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="punk-image punk-reveal-onchain"
              src={image.data}
              alt={`ExpansionPunk #${tokenId}, read from the contract`}
              width={24 * scale}
              height={24 * scale}
              style={{ "--k": scale } as CSSProperties}
            />
            <span className="punk-reveal-beam" aria-hidden="true" />
          </>
        ) : null}
        <PunkImage
          tokenId={tokenId}
          scale={scale}
          alt={revealed ? "" : `ExpansionPunk #${tokenId}`}
          className="punk-reveal-legacy"
        />
      </div>
      <figcaption className="punk-reveal-caption">
        <span className="num">#{tokenId}</span>
        <span className="punk-reveal-badge" data-ready={revealed}>
          {revealed ? "Onchain" : image.isError ? "Migrated" : "Drawing…"}
        </span>
      </figcaption>
    </figure>
  );
}
