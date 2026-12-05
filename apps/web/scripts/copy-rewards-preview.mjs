// Copies the reward-checker data into public/rewards-preview/ and refuses to
// copy anything that does not add up.
//
//   node scripts/copy-rewards-preview.mjs [sourceDir]
//
// sourceDir defaults to the final tree's preview (provisional.py preview --final).
// Rerun it whenever that preview is rebuilt.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(webRoot, "..", "..");
const source = path.resolve(
  process.argv[2] ??
    path.join(repoRoot, ".context", "data", "rewards", "final-2026-12-04", "preview"),
);
const target = path.join(webRoot, "public", "rewards-preview");
const HEX = "0123456789abcdef";

function fail(message) {
  console.error(`copy-rewards-preview: ${message}`);
  process.exit(1);
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

if (!existsSync(path.join(source, "index.json"))) fail(`no index.json in ${source}`);
const index = readJson(path.join(source, "index.json"));

if (index.schema !== "xpunks-participation-preview/1") fail(`unexpected schema ${index.schema}`);
if (typeof index.provisional !== "boolean") fail("index.provisional must be a boolean");
if (index.chainId !== 1) fail(`preview is for chain ${index.chainId}, not Ethereum mainnet`);
if (!Object.values(index.selfChecks ?? {}).every((value) => value === true)) fail("a selfCheck in index.json is false");

const shardFiles = readdirSync(path.join(source, "shards")).sort();
const expectedFiles = [...HEX].map((c) => `${c}.json`);
if (shardFiles.join() !== expectedFiles.join()) fail(`expected shards 0-f, found ${shardFiles.join(", ")}`);

let rows = 0;
let paid = 0;
let total = 0n;
for (const c of HEX) {
  const shard = readJson(path.join(source, "shards", `${c}.json`));
  for (const [address, row] of Object.entries(shard)) {
    if (!/^0x[0-9a-f]{40}$/.test(address)) fail(`shard ${c} has a malformed address ${address}`);
    if (address[2] !== c) fail(`${address} is in shard ${c}`);
    if (!Array.isArray(row) || row.length !== 5 || !/^\d+$/.test(row[0])) fail(`bad row for ${address}`);
    const wei = BigInt(row[0]);
    rows += 1;
    if (wei > 0n) paid += 1;
    total += wei;
  }
}

if (total !== BigInt(index.pools.participationTotalWei)) {
  fail(`shards sum to ${total}, index says ${index.pools.participationTotalWei}`);
}
if (rows !== index.scoredWalletCount) fail(`${rows} rows, index says ${index.scoredWalletCount} scored wallets`);
if (paid !== index.recipientCount) fail(`${paid} paid rows, index says ${index.recipientCount} recipients`);

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });
// The source field names a file in the private repo; the public copy names the onchain read instead.
if (index.treasury) {
  index.treasury.source = `Treasury Safe 0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c read at block ${index.treasury.block}`;
  writeFileSync(path.join(target, "index.json"), `${JSON.stringify(index, null, 2)}\n`, "utf8");
}

console.log(
  `copy-rewards-preview: ${rows} wallets (${paid} paid, ${total} wei) from ${path.relative(repoRoot, source)} ` +
    `to ${path.relative(repoRoot, target)}; provisional=${index.provisional}, snapshot block ${index.snapshot.block}`,
);
