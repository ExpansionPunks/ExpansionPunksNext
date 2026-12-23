import type { Address, Chain } from "viem";
import { mainnet, sepolia } from "viem/chains";

// Verification is intentionally independent of NEXT_PUBLIC_SITE_STAGE: anyone
// should be able to verify a punk straight from the deployed Renderer, even on
// the content-stage site. It reads the mainnet Renderer when one is set, else a
// development Renderer, else nothing.

// IPFS image the live collection references (project Pinata gateway). The
// browser reaches it through the same-origin proxy route /verify/ipfs/{id}
// so the comparison canvas is never cross-origin tainted.
export const IPFS_GATEWAY = "https://gold-thin-moose-287.mypinata.cloud/ipfs";
export const IPFS_IMAGE_CID = "QmaopicL9xSveFUTeuxj4iQDVBKgdg5k3b2iGkHaMzsK6b";

export const TOKEN_MIN = 10000;
const TOKEN_MAX = 19999;

// Sub-perceptual alpha-rounding band (per channel). Matches verify/compare.py.
export const TOLERANCE = 8;

// Perceptual-hash agreement threshold (Hamming distance, out of 64). For 64-bit
// perceptual hashes: 0 = identical, <=5 = near-identical, >10 = different image.
// Matches PERCEPTUAL_THRESHOLD in verify/compare.py.
export const PERCEPTUAL_THRESHOLD = 5;

function normalizeAddress(value: string | undefined): Address | undefined {
  return value && /^0x[0-9a-fA-F]{40}$/.test(value) ? (value as Address) : undefined;
}

type VerifyTarget = { chain: Chain; renderer: Address };

const mainnetRenderer = normalizeAddress(process.env.NEXT_PUBLIC_MAINNET_RENDERER_ADDRESS);
const sepoliaRenderer = normalizeAddress(process.env.NEXT_PUBLIC_SEPOLIA_RENDERER);

/**
 * The renderer the live views read, or null when the build names none. Null
 * hides the Source and Verification views rather than reading a guessed address.
 */
export const verifyTarget: VerifyTarget | null = mainnetRenderer
  ? { chain: mainnet, renderer: mainnetRenderer }
  : sepoliaRenderer
    ? { chain: sepolia, renderer: sepoliaRenderer }
    : null;

export const rendererAbi = [
  {
    type: "function",
    name: "renderSVGWithBackground",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ type: "string" }],
  },
] as const;

/** Imported on first use: viem's client and its actions are only needed once a reader opens a live view. */
export async function getVerifyClient(target: VerifyTarget) {
  const [{ createPublicClient, http }, { mainnetTransport }] = await Promise.all([
    import("viem"),
    import("./rpc-transport"),
  ]);
  const sepoliaRpcUrl = process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL;
  return createPublicClient({
    chain: target.chain,
    transport:
      target.chain.id === mainnet.id
        ? mainnetTransport(process.env.NEXT_PUBLIC_MAINNET_RPC_URL)
        : sepoliaRpcUrl ? http(sepoliaRpcUrl) : http(),
  });
}

export function ipfsProxyPath(tokenId: number) {
  return `/verify/ipfs/${tokenId}`;
}

export function isValidTokenId(id: number) {
  return Number.isInteger(id) && id >= TOKEN_MIN && id <= TOKEN_MAX;
}
