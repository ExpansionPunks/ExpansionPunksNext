"use client";

import Link from "next/link";
import { useReadContract } from "wagmi";
import { WhenMigrationOpen } from "@/components/site/LaunchStatus";
import { onchainMigrationAbi } from "@/lib/migration-contracts";
import { stageConfig } from "@/lib/stage";

/** Legacy punks sent to 0x…dEaD years ago; nobody can sign for that address. */
const PERMANENTLY_BURNED = new Set([18680, 19039]);

export function PunkMigrationStatus({ tokenId }: { tokenId: number }) {
  const currentAddress = stageConfig.current?.address;
  const checkLive = stageConfig.migrationEnabled && Boolean(currentAddress) && !PERMANENTLY_BURNED.has(tokenId);

  const { data: migrated, isPending } = useReadContract({
    address: currentAddress,
    abi: onchainMigrationAbi,
    functionName: "isMigrated",
    args: [BigInt(tokenId)],
    chainId: stageConfig.chainId,
    query: { enabled: checkLive },
  });

  if (PERMANENTLY_BURNED.has(tokenId)) {
    return <>Burned on the legacy contract — cannot be migrated</>;
  }

  return (
    <WhenMigrationOpen fallback="Not migrated yet">
      {!checkLive ? (
        <>Not migrated yet</>
      ) : isPending ? (
        <>Checking onchain status…</>
      ) : migrated === true && currentAddress ? (
        <>
          Migrated onchain.{" "}
          <a
            href={`${stageConfig.explorerBaseUrl}/token/${currentAddress}?a=${tokenId}`}
            rel="noreferrer"
            target="_blank"
          >
            View on Etherscan
          </a>
        </>
      ) : (
        <>
          Not migrated yet. Its holder can migrate it under the same ID.{" "}
          <Link href="/migrate">Open the migration app</Link>
        </>
      )}
    </WhenMigrationOpen>
  );
}
