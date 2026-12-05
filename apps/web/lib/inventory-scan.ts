/**
 * Which tokens of an ERC-721 without enumeration one wallet owns.
 *
 * Every token the wallet owns either sat in the snapshot baseline or reached it
 * in a Transfer inside the scanned range. Those are the candidates; `ownerOf`
 * at the scan's block decides each one, and `balanceOf` at the same block says
 * when all of them have been found.
 *
 * - A balance of zero needs no request beyond the balance itself.
 * - Baseline tokens still held settle it in one multicall, with no logs.
 * - A provider that accepts any block range answers the rest in one request:
 *   the transfers to this wallet, filtered on the indexed `to` topic.
 * - A provider that caps the range (Infura: 10,000 blocks) is walked newest
 *   chunk first, and the walk stops as soon as the balance is accounted for. A
 *   recent buyer or migrator costs a chunk or two, not one per 10,000 blocks
 *   since deployment.
 */
export type BlockRange = { fromBlock: bigint; toBlock: bigint };

/** Token IDs transferred to `to` within the range: one eth_getLogs filtered on the indexed `to` topic. */
export type GetReceived = (range: BlockRange, to: string) => Promise<bigint[]>;

/** `ownerOf` for each token at the scan's block, or null where the call reverts. */
export type OwnersOf = (tokenIds: readonly bigint[]) => Promise<ReadonlyArray<string | null>>;

export const LOG_BLOCK_RANGE = BigInt(9_999);
const CHUNK_PAUSE_MS = 350;
const CHUNK_RETRIES = 5;

type ScanArgs = {
  getReceived: GetReceived;
  ownersOf: OwnersOf;
  wallet: string;
  /** Tokens the wallet held at the end of `fromBlock - 1`. */
  baseline: readonly bigint[];
  fromBlock: bigint;
  toBlock: bigint;
  /** The wallet's `balanceOf` read at `toBlock`. */
  balance: bigint;
  /** False once this provider has refused a full-range query; skip straight to chunks. */
  tryFullRange: boolean;
  sleep?: (ms: number) => Promise<void>;
};

/** `complete` is false when fewer tokens were found than `balance`: the baseline was wrong or the node lagged. */
export type ScanResult = { tokenIds: bigint[]; fullRangeRefused: boolean; complete: boolean };

export async function scanOwnedTokens(args: ScanArgs): Promise<ScanResult> {
  const { getReceived, ownersOf, wallet, baseline, fromBlock, toBlock, balance, tryFullRange, sleep = pause } = args;
  const self = wallet.toLowerCase();
  const checked = new Set<bigint>();
  const owned: bigint[] = [];
  const complete = () => BigInt(owned.length) >= balance;

  async function confirm(candidates: readonly bigint[]) {
    const fresh = [...new Set(candidates)].filter((id) => !checked.has(id));
    if (fresh.length === 0) return;
    fresh.forEach((id) => checked.add(id));
    const owners = await ownersOf(fresh);
    fresh.forEach((id, i) => {
      if (owners[i]?.toLowerCase() === self) owned.push(id);
    });
  }

  const done = (fullRangeRefused = false): ScanResult => ({
    tokenIds: sortTokenIds(owned),
    fullRangeRefused,
    complete: complete(),
  });

  if (balance === BigInt(0)) return done();
  await confirm(baseline);
  if (complete() || fromBlock > toBlock) return done();

  const range = { fromBlock, toBlock };
  if (tryFullRange) {
    let received: bigint[] | null = null;
    try {
      received = await getReceived(range, wallet);
    } catch {
      // Refused (or failed): walk the range in chunks instead.
    }
    if (received) {
      await confirm(received);
      return done();
    }
  }

  const chunks = chunkRange(range).reverse();
  for (const [index, chunk] of chunks.entries()) {
    if (index > 0) await sleep(CHUNK_PAUSE_MS);
    await confirm(await withRetry(() => getReceived(chunk, wallet), sleep));
    if (complete()) break;
  }
  return done(tryFullRange);
}

/** A finished scan, kept so the next one starts from here instead of from deployment. */
export type ScanCheckpoint = { block: bigint; tokenIds: bigint[] };

export function checkpointKey(chainId: number, contract: string, wallet: string) {
  return `xpunks.inventory.${chainId}.${contract.toLowerCase()}.${wallet.toLowerCase()}`;
}

export function serializeCheckpoint({ block, tokenIds }: ScanCheckpoint) {
  return JSON.stringify({ block: block.toString(), tokenIds: tokenIds.map(String) });
}

/** Anything unreadable is no checkpoint; the scan then starts from the snapshot. */
export function parseCheckpoint(raw: string | null): ScanCheckpoint | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { block?: unknown; tokenIds?: unknown };
    if (typeof value.block !== "string" || !Array.isArray(value.tokenIds)) return null;
    if (!value.tokenIds.every((id) => typeof id === "string" && /^\d+$/.test(id))) return null;
    if (!/^\d+$/.test(value.block)) return null;
    return { block: BigInt(value.block), tokenIds: (value.tokenIds as string[]).map(BigInt) };
  } catch {
    return null;
  }
}

export function chunkRange({ fromBlock, toBlock }: BlockRange): BlockRange[] {
  const chunks: BlockRange[] = [];
  for (let start = fromBlock; start <= toBlock; start += LOG_BLOCK_RANGE + BigInt(1)) {
    const end = start + LOG_BLOCK_RANGE;
    chunks.push({ fromBlock: start, toBlock: end < toBlock ? end : toBlock });
  }
  return chunks;
}

async function withRetry<T>(request: () => Promise<T>, sleep: (ms: number) => Promise<void>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < CHUNK_RETRIES; attempt += 1) {
    try {
      return await request();
    } catch (error) {
      lastError = error;
      if (attempt < CHUNK_RETRIES - 1) await sleep(CHUNK_PAUSE_MS * 2 ** attempt);
    }
  }
  throw lastError;
}

function pause(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export function sortTokenIds(tokenIds: readonly bigint[]) {
  return [...tokenIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
