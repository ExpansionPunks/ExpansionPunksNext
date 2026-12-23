import { getAddress, isAddress, zeroAddress, type Address } from "viem";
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

/**
 * The deployed mainnet contracts (docs/mainnet-deployment-record.md). They are immutable, so they are
 * pinned here as well: a mainnet build whose env names anything else keeps migration off, and a holder
 * is never asked to approve a token that is not this one.
 */
export const MAINNET_DEPLOYMENT = {
  token: "0x49e629252049Df49E355C8Bc977c44186D9AF395",
  rewards: "0xce5D7f00eB7759C03973b785A9b46ca76B507885",
  renderer: "0x18d68e939bc89a4eE5Ab33008E830D6798E0C142",
} as const satisfies Record<string, Address>;

function readStage(env: Record<string, string | undefined>): SiteStage {
  const raw = env.NEXT_PUBLIC_SITE_STAGE;
  return raw === "testnet" || raw === "mainnet" ? raw : "content";
}

function normalizeAddress(value: string | undefined): Address | undefined {
  if (!value || !isAddress(value) || value === zeroAddress || value.toLowerCase() === "0x000000000000000000000000000000000000dead") {
    return undefined;
  }
  return getAddress(value);
}

function distinctContracts(...addresses: (Address | undefined)[]) {
  return addresses.every(Boolean) && new Set(addresses.map((address) => address?.toLowerCase())).size === addresses.length;
}

/** Before initialization the distributor has no token. Afterwards it must name the approval target. */
export function matchesDistributorToken(config: StageConfig, start: bigint, token: Address): boolean {
  if (start === BigInt(0)) return token === zeroAddress;
  return token.toLowerCase() === config.current?.address.toLowerCase();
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

/** An HTTPS RPC, or a node on this machine (a local mainnet fork for testing the launch states). */
function readRpcUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    const local = url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost");
    return url.protocol === "https:" || local ? value : undefined;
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
      fromBlock && distinctContracts(legacyAddress, currentAddress, rewards, renderer),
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
    const rpcReady = Boolean(readRpcUrl(env.NEXT_PUBLIC_MAINNET_RPC_URL));
    const same = (a: Address | undefined, b: Address) => a?.toLowerCase() === b.toLowerCase();
    const pinned = same(currentAddress, MAINNET_DEPLOYMENT.token) && same(rewards, MAINNET_DEPLOYMENT.rewards) &&
      same(renderer, MAINNET_DEPLOYMENT.renderer);

    return {
      stage,
      chainId: mainnet.id,
      chainLabel: "Ethereum",
      explorerBaseUrl: "https://etherscan.io",
      walletEnabled: true,
      migrationEnabled: Boolean(current && rewardsMerkleUrl && rpcReady && pinned &&
        distinctContracts(MAINNET_LEGACY_ADDRESS, currentAddress, rewards, renderer)),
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
