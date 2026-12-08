// Build the current legacy-holder census at a pinned mainnet block.
//
// Reads ownerOf() for all 10,000 legacy punks through Multicall3, then classifies
// every distinct owner as EOA or contract via eth_getCode. The output drives the
// fork hardening suite in test/fork/.
//
// Usage: node scripts/fork/build-census.mjs [--block N] [--out PATH]

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createPublicClient, http, parseAbi } from "viem";
import { mainnet } from "viem/chains";

const LEGACY = "0x0D0167A823C6619D430B1a96aD85B888bcF97C37";
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const DEAD = "0x000000000000000000000000000000000000dEaD";
const TREASURY_SAFE = "0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c";

const FIRST_ID = 10000n;
const LAST_ID = 19999n;
const OWNER_BATCH = 500; // ownerOf calls per multicall
const CODE_CONCURRENCY = 6; // parallel eth_getCode requests (Alchemy 429s above ~10)

const legacyAbi = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
]);

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : process.argv[i + 1];
}

function loadEnv(file) {
  if (!fs.existsSync(file)) return {};
  const out = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

function resolveRpc() {
  const fromProcess = process.env.MAINNET_RPC_URL;
  if (fromProcess) return fromProcess;
  const root = loadEnv(".env");
  if (root.MAINNET_RPC_URL) return root.MAINNET_RPC_URL;
  const rewards = loadEnv("scripts/rewards/.env");
  const fallback = rewards.ALCHEMY_RPC || rewards.INFURA_RPC;
  if (fallback) return fallback;
  throw new Error("no mainnet RPC: set MAINNET_RPC_URL in .env");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Alchemy answers bursts of eth_getCode with bare 429s and no Retry-After, so
// back off explicitly rather than relying on the transport retry alone.
async function withRetry(fn, attempts = 8) {
  let delay = 400;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const rateLimited =
        error?.status === 429 || /429|Too Many Requests/i.test(String(error?.message));
      if (attempt >= attempts || !rateLimited) throw error;
      await sleep(delay + Math.floor(Math.random() * 250));
      delay = Math.min(delay * 2, 8000);
    }
  }
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  const rpc = resolveRpc();
  const client = createPublicClient({
    chain: mainnet,
    transport: http(rpc, {
      batch: { wait: 24, batchSize: 20 },
      retryCount: 6,
      retryDelay: 600,
      timeout: 120_000,
    }),
  });

  const blockArg = arg("--block");
  const blockNumber = blockArg ? BigInt(blockArg) : (await client.getBlockNumber()) - 64n;
  const outPath = arg("--out", "test-output/fork/holder-census.json");

  const block = await client.getBlock({ blockNumber });
  console.log(`census at block ${blockNumber} (${block.hash})`);

  const totalSupply = await client.readContract({
    address: LEGACY,
    abi: legacyAbi,
    functionName: "totalSupply",
    blockNumber,
  });
  if (totalSupply !== 10000n) {
    throw new Error(`legacy totalSupply is ${totalSupply}, expected 10000`);
  }

  // ---- 1. ownerOf for every token id -------------------------------------
  const ids = [];
  for (let id = FIRST_ID; id <= LAST_ID; id++) ids.push(id);

  const batches = [];
  for (let i = 0; i < ids.length; i += OWNER_BATCH) {
    batches.push(ids.slice(i, i + OWNER_BATCH));
  }

  // Phase 1 is pinned to a block, so its result is reusable across runs.
  const cachePath = `test-output/fork/.ownerof-cache-${blockNumber}.json`;
  let tokens = {};
  if (fs.existsSync(cachePath)) {
    tokens = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    console.log(`  ownerOf restored from ${cachePath}`);
  }

  let done = 0;
  for (const batch of Object.keys(tokens).length === ids.length ? [] : batches) {
    const results = await withRetry(() =>
      client.multicall({
        multicallAddress: MULTICALL3,
        blockNumber,
        allowFailure: true,
        contracts: batch.map((id) => ({
          address: LEGACY,
          abi: legacyAbi,
          functionName: "ownerOf",
          args: [id],
        })),
      }),
    );
    results.forEach((entry, i) => {
      const id = batch[i].toString();
      tokens[id] = entry.status === "success" ? entry.result : null;
    });
    done += batch.length;
    process.stdout.write(`\r  ownerOf ${done}/${ids.length}`);
  }
  process.stdout.write("\n");

  const unowned = Object.entries(tokens).filter(([, owner]) => owner === null);
  if (unowned.length > 0) {
    throw new Error(`ownerOf reverted for ${unowned.length} ids, first ${unowned[0][0]}`);
  }
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  fs.writeFileSync(cachePath, JSON.stringify(tokens));

  // ---- 2. classify every distinct owner ----------------------------------
  const counts = new Map();
  for (const owner of Object.values(tokens)) {
    const key = owner.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const distinct = [...counts.keys()];
  console.log(`  ${distinct.length} distinct owners`);

  let codeDone = 0;
  const codes = await mapWithConcurrency(distinct, CODE_CONCURRENCY, async (address) => {
    const code = await withRetry(() => client.getCode({ address, blockNumber }));
    codeDone += 1;
    if (codeDone % 100 === 0) process.stdout.write(`\r  getCode ${codeDone}/${distinct.length}`);
    return code ?? "0x";
  });
  process.stdout.write(`\r  getCode ${distinct.length}/${distinct.length}\n`);

  const owners = distinct
    .map((address, i) => {
      const code = codes[i];
      const codeSize = code === "0x" ? 0 : (code.length - 2) / 2;
      return {
        address,
        tokenCount: counts.get(address),
        isContract: codeSize > 0,
        codeSize,
      };
    })
    .sort((a, b) => b.tokenCount - a.tokenCount || a.address.localeCompare(b.address));

  const contracts = owners.filter((o) => o.isContract);
  const eoas = owners.filter((o) => !o.isContract);
  const dead = owners.find((o) => o.address === DEAD.toLowerCase());
  const safe = owners.find((o) => o.address === TREASURY_SAFE.toLowerCase());

  const summary = {
    distinctOwners: owners.length,
    eoaOwners: eoas.length,
    contractOwners: contracts.length,
    tokensHeldByEoas: eoas.reduce((s, o) => s + o.tokenCount, 0),
    tokensHeldByContracts: contracts.reduce((s, o) => s + o.tokenCount, 0),
    tokensAtDead: dead?.tokenCount ?? 0,
    tokensAtTreasurySafe: safe?.tokenCount ?? 0,
    largestHolder: owners[0]?.address ?? null,
    largestHolderCount: owners[0]?.tokenCount ?? 0,
    migratableTokens: 10000 - (dead?.tokenCount ?? 0),
  };

  const output = {
    schema: 1,
    legacy: LEGACY,
    blockNumber: Number(blockNumber),
    blockHash: block.hash,
    blockTimestamp: Number(block.timestamp),
    summary,
    owners,
    tokens,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(output, null, 1));

  // Compact, flat-array companion file. The full census carries a 10,000-entry
  // token map that is expensive to parse from Solidity; the fork suite reads
  // this instead.
  const DELEGATION_CODE_SIZE = 23; // EIP-7702: 0xef0100 || 20-byte delegate
  const delegated = contracts.filter((o) => o.codeSize === DELEGATION_CODE_SIZE);
  const realContracts = contracts.filter((o) => o.codeSize !== DELEGATION_CODE_SIZE);
  const eoaSample = eoas.slice(0, 50);

  const forkInputs = {
    schema: 1,
    blockNumber: Number(blockNumber),
    blockHash: block.hash,
    contractHolders: contracts.map((o) => o.address),
    contractHolderCounts: contracts.map((o) => o.tokenCount),
    delegated7702: delegated.map((o) => o.address),
    delegated7702Counts: delegated.map((o) => o.tokenCount),
    realContracts: realContracts.map((o) => o.address),
    realContractCounts: realContracts.map((o) => o.tokenCount),
    topHolders: owners.slice(0, 25).map((o) => o.address),
    topHolderCounts: owners.slice(0, 25).map((o) => o.tokenCount),
    eoaSample: eoaSample.map((o) => o.address),
    eoaSampleCounts: eoaSample.map((o) => o.tokenCount),
    // Full owner set, for the population sweep. Token ids are read back onchain
    // via tokenOfOwnerByIndex rather than carried here, to keep the parse small.
    allOwners: owners.map((o) => o.address),
    allOwnerCounts: owners.map((o) => o.tokenCount),
    allOwnerCodeSizes: owners.map((o) => o.codeSize),
  };
  const forkInputsPath = path.join(path.dirname(outPath), "fork-inputs.json");
  fs.writeFileSync(forkInputsPath, JSON.stringify(forkInputs, null, 1));
  console.log(`  fork inputs written to ${forkInputsPath}`);

  console.log("");
  console.log("=== census summary ===");
  for (const [k, v] of Object.entries(summary)) console.log(`  ${k}: ${v}`);
  console.log("");
  console.log(`written to ${outPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
