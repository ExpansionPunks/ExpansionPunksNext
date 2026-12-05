import type { Address } from "viem";
import { tokenEvents } from "@/lib/migration-receipt";
import { stageConfig } from "@/lib/stage";

export const activeMigrationContracts: {
  chainId: number;
  chainLabel: string;
  explorerBaseUrl: string;
  testnet: boolean;
  legacy?: Address;
  current?: Address;
  rewards?: Address;
} = {
  chainId: stageConfig.chainId,
  chainLabel: stageConfig.chainLabel,
  explorerBaseUrl: stageConfig.explorerBaseUrl,
  testnet: stageConfig.stage === "testnet",
  legacy: stageConfig.legacy?.address,
  current: stageConfig.current?.address,
  rewards: stageConfig.rewards,
};

export const migrationEnabled = stageConfig.migrationEnabled;

// Gas, measured against the REAL ERC721Enumerable legacy collection on a mainnet
// fork at block 25,968,000 (test/fork/MigrationTruth.t.sol):
//
//   migrate() single      229,269
//   migrateBatch          ~87,000 per token
//   reward-hook reserve   303,968 (required after the batch loop completes)
//   full 25-token batch   ~2,527,443
//
// The earlier figure recorded here (1,026,080) came from the unit suite, whose
// legacy stand-in is a plain ERC721 rather than ERC721Enumerable; it understates
// per-token transfer cost by 2.52x. Do not size anything from it.
//
// No explicit `gas` is set on the writeContract calls below, and that is
// deliberate: eth_estimateGas executes the real path, so it accounts for the
// reward hook and cannot under-fund it. A hardcoded limit would be strictly
// worse - it can only be wrong when conditions change.
export const maxMigrationBatchSize = 25;

export const legacyMigrationAbi = [
  {
    type: "function",
    name: "ownerOf",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "isApprovedForAll",
    inputs: [
      { name: "owner", type: "address" },
      { name: "operator", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "setApprovalForAll",
    inputs: [
      { name: "operator", type: "address" },
      { name: "approved", type: "bool" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
] as const;

export const onchainMigrationAbi = [
  {
    type: "function",
    name: "isMigrated",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "migrate",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "migrateBatch",
    inputs: [{ name: "tokenIds", type: "uint256[]" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "tokenURI",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "totalMigrated",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  ...tokenEvents,
  { type: "error", name: "BatchTooLarge", inputs: [] },
  { type: "error", name: "RewardsNotInitialized", inputs: [] },
  { type: "error", name: "InvalidRewards", inputs: [] },
  { type: "error", name: "InsufficientGasForRewardHook", inputs: [] },
  {
    type: "error",
    name: "ERC721InsufficientApproval",
    inputs: [
      { name: "operator", type: "address" },
      { name: "tokenId", type: "uint256" },
    ],
  },
  {
    type: "error",
    name: "ERC721IncorrectOwner",
    inputs: [
      { name: "sender", type: "address" },
      { name: "tokenId", type: "uint256" },
      { name: "owner", type: "address" },
    ],
  },
  {
    type: "error",
    name: "ERC721NonexistentToken",
    inputs: [{ name: "tokenId", type: "uint256" }],
  },
] as const;
