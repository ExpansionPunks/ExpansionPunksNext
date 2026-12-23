import { fallback, http, type Transport } from "viem";

/**
 * Public mainnet endpoints tried after the configured RPC, in order. Both
 * accept browser requests from any origin and answer eth_call at the latest
 * block. Neither serves the holder inventory scan (eth_getLogs over 9,999
 * blocks of history): publicnode refuses older blocks and drpc caps ranges at
 * 100 blocks. That scan needs the configured RPC. Checked 2026-12-23.
 */
export const MAINNET_FALLBACK_RPCS = [
  "https://ethereum-rpc.publicnode.com",
  "https://eth.drpc.org",
] as const;

/** The configured RPC first, then the public fallbacks. Without a configured RPC, viem's chain default. */
export function mainnetRpcUrls(configured: string | undefined): string[] {
  return configured ? [configured, ...MAINNET_FALLBACK_RPCS] : [];
}

/**
 * One retry on the configured RPC before moving on, so a rate-limited or
 * exhausted key degrades to the fallbacks within a second or two instead of
 * failing the page. Reverts are not retried elsewhere (viem's fallback rethrows
 * them), so a real "no such token" answer is never replaced by another node's.
 */
export function mainnetTransport(configured: string | undefined): Transport {
  const urls = mainnetRpcUrls(configured);
  if (urls.length === 0) return http();
  const [primary, ...rest] = urls;
  return fallback([http(primary, { retryCount: 1 }), ...rest.map((url) => http(url, { retryCount: 0 }))]);
}
