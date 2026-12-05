import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkRange, parseCheckpoint, scanOwnedTokens, serializeCheckpoint } from "./inventory-scan.ts";

const ME = "0x00000000000000000000000000000000000000aa";
const YOU = "0x00000000000000000000000000000000000000bb";
const ZERO = "0x0000000000000000000000000000000000000000";
const HEAD = BigInt(200_000);

type Transfer = { block: number; from: string; to: string; tokenId: number };

const id = (n: number) => BigInt(n);

/** A chain whose ownerOf and balanceOf come from replaying every transfer, the way a node answers. */
function chain(transfers: Transfer[], { maxRange }: { maxRange?: bigint } = {}) {
  const owner = new Map<bigint, string>();
  for (const t of transfers) owner.set(id(t.tokenId), t.to.toLowerCase());
  const logRequests: Array<{ fromBlock: bigint; toBlock: bigint }> = [];
  let ownerReads = 0;
  return {
    logRequests,
    ownerReads: () => ownerReads,
    balance: (wallet: string) => BigInt([...owner.values()].filter((o) => o === wallet.toLowerCase()).length),
    getReceived: async (range: { fromBlock: bigint; toBlock: bigint }, to: string) => {
      logRequests.push(range);
      if (maxRange !== undefined && range.toBlock - range.fromBlock > maxRange) throw new Error("range exceeds limit of 10000");
      return transfers
        .filter((t) => BigInt(t.block) >= range.fromBlock && BigInt(t.block) <= range.toBlock && t.to.toLowerCase() === to.toLowerCase())
        .map((t) => id(t.tokenId));
    },
    ownersOf: async (tokenIds: readonly bigint[]) => {
      ownerReads += 1;
      return tokenIds.map((t) => owner.get(t) ?? null);
    },
  };
}

const noSleep = async () => {};

function scan(c: ReturnType<typeof chain>, wallet: string, opts: { baseline?: bigint[]; fromBlock?: bigint; tryFullRange?: boolean } = {}) {
  return scanOwnedTokens({
    getReceived: c.getReceived,
    ownersOf: c.ownersOf,
    wallet,
    baseline: opts.baseline ?? [],
    fromBlock: opts.fromBlock ?? BigInt(1),
    toBlock: HEAD,
    balance: c.balance(wallet),
    tryFullRange: opts.tryFullRange ?? true,
    sleep: noSleep,
  });
}

// Mixed case on purpose: logs and ownerOf come back checksummed, the connected wallet may not.
const HISTORY: Transfer[] = [
  { block: 10, from: ZERO, to: ME.toUpperCase().replace("0X", "0x"), tokenId: 10001 },
  { block: 10, from: ZERO, to: YOU, tokenId: 10002 },
  { block: 25_000, from: ME, to: YOU, tokenId: 10001 },
  { block: 25_000, from: YOU, to: ME, tokenId: 10002 },
  { block: 131_000, from: YOU, to: ME, tokenId: 10001 },
  { block: 140_500, from: ME, to: ME, tokenId: 10002 },
  { block: 148_000, from: ZERO, to: YOU, tokenId: 10003 },
];

test("a wallet holding none needs no log request at all", async () => {
  const c = chain(HISTORY);
  const result = await scan(c, "0x00000000000000000000000000000000000000cc");
  assert.deepEqual(result.tokenIds, []);
  assert.equal(c.logRequests.length, 0);
  assert.equal(c.ownerReads(), 0);
});

test("a permissive provider answers in one filtered request", async () => {
  const c = chain(HISTORY);
  const result = await scan(c, ME);
  assert.deepEqual(result.tokenIds, [id(10001), id(10002)]);
  assert.equal(c.logRequests.length, 1);
  assert.equal(result.fullRangeRefused, false);
});

test("a range-capped provider is walked newest first and stops once the balance is found", async () => {
  const c = chain(HISTORY, { maxRange: BigInt(9_999) });
  const result = await scan(c, ME);
  assert.deepEqual(result.tokenIds, [id(10001), id(10002)]);
  assert.equal(result.fullRangeRefused, true);
  const walked = c.logRequests.slice(1);
  assert.ok(walked.length < chunkRange({ fromBlock: BigInt(1), toBlock: HEAD }).length, "stops before reaching deployment");
  assert.ok(walked.at(-1)!.fromBlock <= BigInt(131_000), "reached the newest acquisition");
});

test("once refused, the next scan goes straight to chunks", async () => {
  const c = chain(HISTORY, { maxRange: BigInt(9_999) });
  await scan(c, ME, { tryFullRange: false });
  assert.ok(c.logRequests.every((r) => r.toBlock - r.fromBlock <= BigInt(9_999)));
});

test("snapshot tokens still held settle it without reading any logs", async () => {
  const c = chain([...HISTORY, { block: 150_000, from: ZERO, to: YOU, tokenId: 10009 }]);
  const result = await scan(c, YOU, { baseline: [id(10003), id(10009)], fromBlock: BigInt(160_000) });
  assert.deepEqual(result.tokenIds, [id(10003), id(10009)]);
  assert.equal(c.logRequests.length, 0);
});

test("a snapshot token sold since is dropped and a later purchase is found", async () => {
  const c = chain(HISTORY, { maxRange: BigInt(9_999) });
  const result = await scan(c, ME, { baseline: [id(10001)], fromBlock: BigInt(20_000) });
  assert.deepEqual(result.tokenIds, [id(10001), id(10002)]);
});

test("a baseline that missed a token reports the scan incomplete", async () => {
  const c = chain(HISTORY);
  // ME held 10001 and 10002 at block 145,000; a baseline listing only 10001 cannot account for the balance.
  const result = await scan(c, ME, { baseline: [id(10001)], fromBlock: BigInt(145_001) });
  assert.equal(result.complete, false);
  const full = await scan(c, ME);
  assert.equal(full.complete, true);
});

test("a checkpoint from an earlier scan means only newer blocks are read", async () => {
  const c = chain(HISTORY, { maxRange: BigInt(9_999) });
  const first = await scan(c, ME, { tryFullRange: false });
  const checkpoint = parseCheckpoint(serializeCheckpoint({ block: HEAD, tokenIds: first.tokenIds }))!;
  const before = c.logRequests.length;
  const again = await scanOwnedTokens({
    getReceived: c.getReceived,
    ownersOf: c.ownersOf,
    wallet: ME,
    baseline: checkpoint.tokenIds,
    fromBlock: checkpoint.block + BigInt(1),
    toBlock: HEAD,
    balance: c.balance(ME),
    tryFullRange: false,
    sleep: noSleep,
  });
  assert.deepEqual(again.tokenIds, first.tokenIds);
  assert.equal(again.complete, true);
  assert.equal(c.logRequests.length, before, "no log read when nothing changed since the checkpoint");
});

test("a damaged checkpoint is ignored", () => {
  for (const raw of [null, "", "{", "[]", '{"block":"12","tokenIds":["x"]}', '{"block":-1,"tokenIds":[]}']) {
    assert.equal(parseCheckpoint(raw), null, String(raw));
  }
});

test("chunks cover the range end to end without overlap", () => {
  const chunks = chunkRange({ fromBlock: BigInt(5), toBlock: BigInt(30_000) });
  assert.equal(chunks[0].fromBlock, BigInt(5));
  assert.equal(chunks.at(-1)!.toBlock, BigInt(30_000));
  for (let i = 1; i < chunks.length; i += 1) assert.equal(chunks[i].fromBlock, chunks[i - 1].toBlock + BigInt(1));
});
