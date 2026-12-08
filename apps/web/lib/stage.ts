import type { Address } from "viem";
import { mainnet, sepolia } from "wagmi/chains";

// One deploy stage drives chain, contracts, wallet, and migration availability.
type SiteStage = "content" | "testnet" | "mainnet";

export type CollectionSource =
  | { strategy: "events"; address: Address; fromBlock: bigint; snapshotUrl?: string }
  | { strategy: "enumerable"; address: Address };

export type StageConfig = {
  stage: SiteStage;
  chainId: number;
  chainLabel: string;
  explorerBaseUrl: string;
  walletEnabled: boolean;
  migrationEnabled: boolean;
  legacy?: CollectionSource;
  current?: CollectionSource;
  rewards?: Address;
  rewardsMerkleUrl?: string;
  renderer?: Address;
};

/** The legacy ERC-721 on Ethereum, the collection every stage ultimately describes. */
export const MAINNET_LEGACY_ADDRESS: Address = "0x0d0167a823c6619d430b1a96ad85b888bcf97c37";

function readStage(env: Record<string, string | undefined>): SiteStage {
  const raw = env.NEXT_PUBLIC_SITE_STAGE;
  return raw === "testnet" || raw === "mainnet" ? raw : "content";
}

function normalizeAddress(value: string | undefined): Address | undefined {
  return value && /^0x[0-9a-fA-F]{40}$/.test(value) ? (value as Address) : undefined;
}

function readBlock(value: string | undefined, fallback = BigInt(0)): bigint {
  if (!value) return fallback;
  try {
    return BigInt(value);
  } catch {
    return fallback;
  }
}

function readPositiveBlock(value: string | undefined): bigint | undefined {
  const block = readBlock(value);
  return block > BigInt(0) ? block : undefined;
}

function readHttpsUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The build-time environment, read as literal `process.env.X` expressions.
 *
 * This indirection is load-bearing. Next inlines `process.env.NEXT_PUBLIC_*`
 * into client bundles only when it appears as a literal static member
 * expression; it cannot follow the value through a parameter. Reading
 * `env.NEXT_PUBLIC_SEPOLIA_LEGACY` inside `resolveStageConfig` therefore
 * resolved correctly on the server, where `process.env` is real, and to nothing
 * in the browser - so the client silently fell back to the content stage with no
 * contracts configured, while the server rendered the holder app as enabled.
 *
 * Every variable the stage depends on has to be named literally here.
 */
const BUILD_ENV = {
  NEXT_PUBLIC_SITE_STAGE: process.env.NEXT_PUBLIC_SITE_STAGE,
  NEXT_PUBLIC_SEPOLIA_LEGACY: process.env.NEXT_PUBLIC_SEPOLIA_LEGACY,
  NEXT_PUBLIC_SEPOLIA_CURRENT: process.env.NEXT_PUBLIC_SEPOLIA_CURRENT,
  NEXT_PUBLIC_SEPOLIA_REWARDS: process.env.NEXT_PUBLIC_SEPOLIA_REWARDS,
  NEXT_PUBLIC_SEPOLIA_RENDERER: process.env.NEXT_PUBLIC_SEPOLIA_RENDERER,
  NEXT_PUBLIC_SEPOLIA_FROM_BLOCK: process.env.NEXT_PUBLIC_SEPOLIA_FROM_BLOCK,
  NEXT_PUBLIC_MAINNET_MIGRATION_ADDRESS: process.env.NEXT_PUBLIC_MAINNET_MIGRATION_ADDRESS,
  NEXT_PUBLIC_MAINNET_RENDERER_ADDRESS: process.env.NEXT_PUBLIC_MAINNET_RENDERER_ADDRESS,
  NEXT_PUBLIC_MAINNET_REWARDS: process.env.NEXT_PUBLIC_MAINNET_REWARDS,
  NEXT_PUBLIC_MAINNET_MERKLE_URL: process.env.NEXT_PUBLIC_MAINNET_MERKLE_URL,
  NEXT_PUBLIC_MAINNET_RPC_URL: process.env.NEXT_PUBLIC_MAINNET_RPC_URL,
  NEXT_PUBLIC_MAINNET_FROM_BLOCK: process.env.NEXT_PUBLIC_MAINNET_FROM_BLOCK,
} satisfies Record<string, string | undefined>;

export function resolveStageConfig(
  env: Record<string, string | undefined> = BUILD_ENV,
): StageConfig {
  const stage = readStage(env);

  if (stage === "testnet") {
    const legacyAddress = normalizeAddress(env.NEXT_PUBLIC_SEPOLIA_LEGACY);
    const currentAddress = normalizeAddress(env.NEXT_PUBLIC_SEPOLIA_CURRENT);
    const rewards = normalizeAddress(env.NEXT_PUBLIC_SEPOLIA_REWARDS);
    const renderer = normalizeAddress(env.NEXT_PUBLIC_SEPOLIA_RENDERER);
    const fromBlock = readPositiveBlock(env.NEXT_PUBLIC_SEPOLIA_FROM_BLOCK);
    const rehearsalReady = Boolean(
      legacyAddress && currentAddress && rewards && renderer && fromBlock,
    );
    const legacy: CollectionSource | undefined = legacyAddress && fromBlock
      ? {
          strategy: "events",
          address: legacyAddress,
          fromBlock,
          snapshotUrl: "/inventory/sepolia.json",
        }
      : undefined;
    const current: CollectionSource | undefined = currentAddress && fromBlock
      ? {
          strategy: "events",
          address: currentAddress,
          fromBlock,
          snapshotUrl: "/inventory/sepolia.json",
        }
      : undefined;

    return {
      stage,
      chainId: sepolia.id,
      chainLabel: "Sepolia",
      explorerBaseUrl: "https://sepolia.etherscan.io",
      walletEnabled: rehearsalReady,
      migrationEnabled: rehearsalReady,
      legacy,
      current,
      rewards,
      rewardsMerkleUrl: rehearsalReady ? "/rewards/testnet-merkle.json" : undefined,
      renderer,
    };
  }
  if (stage === "mainnet") {
    const currentAddress = normalizeAddress(
      env.NEXT_PUBLIC_MAINNET_MIGRATION_ADDRESS,
    );
    const fromBlock = readPositiveBlock(env.NEXT_PUBLIC_MAINNET_FROM_BLOCK);
    const current: CollectionSource | undefined = currentAddress && fromBlock
      ? {
          strategy: "events",
          address: currentAddress,
          fromBlock,
        }
      : undefined;
    const rewards = normalizeAddress(env.NEXT_PUBLIC_MAINNET_REWARDS);
    const renderer = normalizeAddress(env.NEXT_PUBLIC_MAINNET_RENDERER_ADDRESS);
    const rewardsMerkleUrl = readHttpsUrl(env.NEXT_PUBLIC_MAINNET_MERKLE_URL);
    const rpcReady = Boolean(readHttpsUrl(env.NEXT_PUBLIC_MAINNET_RPC_URL));

    return {
      stage,
      chainId: mainnet.id,
      chainLabel: "Ethereum",
      explorerBaseUrl: "https://etherscan.io",
      walletEnabled: true,
      migrationEnabled: Boolean(current && rewards && renderer && rewardsMerkleUrl && rpcReady),
      legacy: { strategy: "enumerable", address: MAINNET_LEGACY_ADDRESS },
      current,
      rewards,
      rewardsMerkleUrl,
      renderer,
    };
  }

  return {
    stage,
    chainId: mainnet.id,
    chainLabel: "Ethereum",
    explorerBaseUrl: "https://etherscan.io",
    walletEnabled: false,
    migrationEnabled: false,
  };
}

export const stageConfig: StageConfig = resolveStageConfig();
