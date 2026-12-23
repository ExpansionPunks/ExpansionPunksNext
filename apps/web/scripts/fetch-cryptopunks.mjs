// Fills public/collection/cryptopunks/ with the CryptoPunk images the Siblings
// section shows, read from the onchain CryptopunksData contract at build time.
//
// The images are not ours: they belong to the CryptoPunks rights holder and are
// shown for comparison only. They never enter git (the public repo ignores the
// folder); every build reads them from the chain instead. Only the punks that
// are some ExpansionPunk's sibling are fetched, and files already present are
// kept, so a local build with the images on disk makes no requests.
//
// A failed fetch never fails the build. The section then shows the difference
// mask and the link to cryptopunks.app without the picture.
//
//   node scripts/fetch-cryptopunks.mjs
//   CRYPTOPUNKS_RPC_URL=https://... node scripts/fetch-cryptopunks.mjs

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { createPublicClient, http, parseAbi } from "viem";
import { mainnet } from "viem/chains";

const DATA_CONTRACT = "0x16F5A35647D6F03D5D3da7b35409D65ba03aF3B2";
const ABI = parseAbi(["function punkImage(uint16 index) view returns (bytes)"]);
const SIZE = 24;
// punkImage costs about 0.86M gas; 25 per multicall stays well under the usual eth_call cap.
const CHUNK = 25;
const PARALLEL = 4;

const publicDir = new URL("../public/collection/", import.meta.url);
const outDir = process.env.CRYPTOPUNKS_OUT_DIR
  ? new URL(`file:///${process.env.CRYPTOPUNKS_OUT_DIR.replace(/\\/g, "/").replace(/\/?$/, "/")}`)
  : new URL("cryptopunks/", publicDir);
const rpc =
  process.env.CRYPTOPUNKS_RPC_URL || process.env.NEXT_PUBLIC_MAINNET_RPC_URL || "https://ethereum-rpc.publicnode.com";

function neededIds() {
  const ids = new Set();
  const dir = new URL("siblings/", publicDir);
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    const shard = JSON.parse(readFileSync(new URL(name, dir), "utf8"));
    for (const siblings of Object.values(shard.tokens)) for (const [id] of siblings) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b);
}

const fileFor = (id) => new URL(`punk${String(id).padStart(4, "0")}.png`, outDir);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** A 24x24 RGBA PNG from the contract's 2,304 bytes (row-major RGBA). */
function png(rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
  for (let y = 0; y < SIZE; y++) rgba.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function main() {
  const ids = neededIds();
  const missing = ids.filter((id) => !existsSync(fileFor(id)));
  if (missing.length === 0) {
    console.log(`cryptopunks: all ${ids.length} sibling images present`);
    return;
  }
  console.log(`cryptopunks: fetching ${missing.length} of ${ids.length} images from CryptopunksData`);
  mkdirSync(outDir, { recursive: true });

  const client = createPublicClient({ chain: mainnet, transport: http(rpc, { retryCount: 3, timeout: 30_000 }) });
  const chunks = [];
  for (let i = 0; i < missing.length; i += CHUNK) chunks.push(missing.slice(i, i + CHUNK));

  let written = 0;
  let failed = 0;
  let next = 0;
  async function worker() {
    while (next < chunks.length) {
      const batch = chunks[next++];
      try {
        const results = await client.multicall({
          contracts: batch.map((id) => ({ address: DATA_CONTRACT, abi: ABI, functionName: "punkImage", args: [id] })),
          allowFailure: true,
          batchSize: 0,
        });
        results.forEach((result, i) => {
          const bytes = result.status === "success" ? Buffer.from(result.result.slice(2), "hex") : null;
          if (bytes && bytes.length === SIZE * SIZE * 4) {
            writeFileSync(fileFor(batch[i]), png(bytes));
            written++;
          } else {
            failed++;
          }
        });
      } catch (error) {
        failed += batch.length;
        console.warn(`cryptopunks: batch starting at #${batch[0]} failed: ${error.shortMessage ?? error.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  console.log(`cryptopunks: wrote ${written}, failed ${failed}`);
}

main().catch((error) => {
  // Never fail the build over these images; the section falls back to the mask.
  console.warn(`cryptopunks: skipped (${error.message})`);
});
