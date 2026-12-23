"use client";

import { useQuery } from "@tanstack/react-query";
import { parseAbi, parseAbiItem, type Address } from "viem";
import { usePublicClient } from "wagmi";
import { useViewerWallet } from "@/components/wallet/useViewerWallet";
import {
  activeInventoryChainId,
  activeInventoryDeployment,
  enumerableOwnerAbi,
  type InventoryCollection,
} from "@/lib/collection-contracts";
import {
  checkpointKey,
  parseCheckpoint,
  scanOwnedTokens,
  serializeCheckpoint,
  sortTokenIds,
  type GetReceived,
  type OwnersOf,
  type ScanCheckpoint,
} from "@/lib/inventory-scan";
import { CHAIN_STATE, readPolicy } from "@/lib/read-policy";

type CollectionKind = "legacy" | "current";

const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
);

export function usePunkInventory(kind: CollectionKind) {
  const { address } = useViewerWallet();
  const client = usePublicClient({ chainId: activeInventoryChainId });
  const collection = activeInventoryDeployment[kind];

  const query = useQuery({
    queryKey: [
      CHAIN_STATE,
      "owned",
      activeInventoryChainId,
      address,
      kind,
      collection?.address,
      collection?.strategy === "events" ? collection.snapshotUrl : undefined,
    ],
    enabled: Boolean(address && client && collection),
    ...readPolicy.wallet,
    queryFn: async () => {
      if (!address || !client || !collection) return [];

      debugInventory("query-start", {
        address,
        contract: collection.address,
        kind,
        strategy: collection.strategy,
      });

      try {
        let tokenIds: bigint[];
        if (collection.strategy === "enumerable") {
          const count = await client.readContract({
            address: collection.address,
            abi: enumerableOwnerAbi,
            functionName: "balanceOf",
            args: [address],
          });

          tokenIds = await Promise.all(
            Array.from({ length: Number(count) }, (_, index) =>
              client.readContract({
                address: collection.address,
                abi: enumerableOwnerAbi,
                functionName: "tokenOfOwnerByIndex",
                args: [address, BigInt(index)],
              }),
            ),
          ).then(sortTokenIds);
        } else {
          tokenIds = await tokensFromEvents(client, collection, address);
        }

        debugInventory("query-success", {
          address,
          contract: collection.address,
          count: tokenIds.length,
          kind,
          sample: tokenIds.slice(0, 5).map(String),
          strategy: collection.strategy,
        });
        return tokenIds;
      } catch (error) {
        debugInventory("query-error", {
          address,
          contract: collection.address,
          error: error instanceof Error ? error.message : String(error),
          kind,
          strategy: collection.strategy,
        });
        throw error;
      }
    },
  });

  return {
    ...query,
    collection,
    deployment: activeInventoryDeployment,
    tokenIds: query.data ?? [],
  };
}

function debugInventory(event: string, details: Record<string, unknown>) {
  if (process.env.NODE_ENV === "development") {
    console.info(`[HolderInventory] ${event}`, JSON.stringify(details));
  }
}

async function tokensFromEvents(
  client: NonNullable<ReturnType<typeof usePublicClient>>,
  collection: Extract<InventoryCollection, { strategy: "events" }>,
  address: Address,
) {
  const wallet = address.toLowerCase();
  const baseline = collection.snapshotUrl
    ? await loadOwnershipSnapshot(collection.snapshotUrl, collection.address, wallet)
    : { blockNumber: collection.fromBlock - BigInt(1), tokenIds: [] };
  const latestBlock = await client.getBlockNumber();
  const balance = await client.readContract({
    address: collection.address,
    abi: ownerAbi,
    functionName: "balanceOf",
    args: [address],
    blockNumber: latestBlock,
  });
  debugInventory("event-scan", {
    address,
    balance: balance.toString(),
    baselineBlock: baseline.blockNumber.toString(),
    contract: collection.address,
    latestBlock: latestBlock.toString(),
    snapshotCount: baseline.tokenIds.length,
  });

  const getReceived: GetReceived = async (range, to) => {
    const logs = await client.getLogs({
      address: collection.address,
      event: transferEvent,
      args: { to: to as Address },
      ...range,
    });
    return logs.flatMap(({ args }) => (args.tokenId === undefined ? [] : [args.tokenId]));
  };

  const ownersOf: OwnersOf = async (tokenIds) => {
    const results = await client.multicall({
      allowFailure: true,
      blockNumber: latestBlock,
      batchSize: 4_096,
      contracts: tokenIds.map((tokenId) => ({
        address: collection.address,
        abi: ownerAbi,
        functionName: "ownerOf" as const,
        args: [tokenId] as const,
      })),
    });
    return results.map((result) => (result.status === "success" ? result.result : null));
  };

  const scanFrom = async (start: { blockNumber: bigint; tokenIds: readonly bigint[] }) => {
    const scan = await scanOwnedTokens({
      getReceived,
      ownersOf,
      wallet: address,
      baseline: start.tokenIds,
      fromBlock: start.blockNumber + BigInt(1),
      toBlock: latestBlock,
      balance,
      tryFullRange: !fullRangeRefused,
    });
    if (scan.fullRangeRefused) fullRangeRefused = true;
    return scan;
  };

  const key = checkpointKey(activeInventoryChainId, collection.address, address);
  const checkpoint = readCheckpoint(key);
  let scan =
    checkpoint && checkpoint.block > baseline.blockNumber && checkpoint.block <= latestBlock
      ? await scanFrom({ blockNumber: checkpoint.block, tokenIds: checkpoint.tokenIds })
      : null;
  if (!scan?.complete) scan = await scanFrom(baseline);
  if (scan.complete) writeCheckpoint(key, { block: latestBlock, tokenIds: scan.tokenIds });
  return scan.tokenIds;
}

function readCheckpoint(key: string) {
  try {
    return parseCheckpoint(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeCheckpoint(key: string, checkpoint: ScanCheckpoint) {
  try {
    window.localStorage.setItem(key, serializeCheckpoint(checkpoint));
  } catch {
    // Storage can be full or refused; the next visit scans from the snapshot again.
  }
}

// Set once the RPC refuses a full-range log query, so later scans in this tab skip the attempt.
let fullRangeRefused = false;

const ownerAbi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function ownerOf(uint256 tokenId) view returns (address)",
]);
type OwnershipSnapshot = {
  chainId: number;
  blockNumber: string;
  contracts: Record<string, Record<string, number[]>>;
};

async function loadOwnershipSnapshot(
  url: string,
  contract: Address,
  wallet: string,
) {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error("Inventory snapshot is unavailable.");

  const snapshot = (await response.json()) as OwnershipSnapshot;
  if (snapshot.chainId !== activeInventoryChainId) {
    throw new Error("Inventory snapshot is for the wrong chain.");
  }

  const contractOwnership = snapshot.contracts[contract.toLowerCase()];
  if (!contractOwnership) {
    throw new Error("Inventory snapshot does not match the active contracts.");
  }
  const tokenIds = contractOwnership[wallet]?.map(BigInt) ?? [];

  return {
    blockNumber: BigInt(snapshot.blockNumber),
    tokenIds,
  };
}
