// Build a Sepolia-chainId, tester-only participation tree from a roster.
// Writes allocations.json + merkle.json under the TESTNET output dir only.
// Usage: TESTERS_PATH=script/testnet/testers.json node scripts/testnet/build-testnet-tree.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");
const TESTERS = process.env.TESTERS_PATH ?? path.join(ROOT, "script", "testnet", "testers.json");
const OUT_DIR = process.env.TESTNET_OUT_DIR ?? path.join(ROOT, ".context", "data", "rewards", "output", "testnet");
const ALLOC = path.join(OUT_DIR, "allocations.json");
const MERKLE = path.join(OUT_DIR, "merkle.json");
const BUILD_MERKLE = path.join(ROOT, "scripts", "rewards", "build-merkle.mjs");

const roster = JSON.parse(fs.readFileSync(TESTERS, "utf8"));
if (!Array.isArray(roster.testers) || roster.testers.length === 0) throw new Error("testers.json must contain a non-empty 'testers' array");
const allocations = {};
let pool = 0n;
for (const t of roster.testers) {
  if (allocations[t.address]) throw new Error(`duplicate tester address: ${t.address}`);
  const amt = BigInt(t.participationAmountWei);
  if (amt <= 0n) throw new Error(`tester ${t.address} has non-positive amount`);
  allocations[t.address] = t.participationAmountWei;
  pool += amt;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(ALLOC, JSON.stringify({ poolWei: pool.toString(), allocations }, null, 2) + "\n");

execFileSync("node", [BUILD_MERKLE], {
  env: { ...process.env, CHAIN_ID: "11155111", ALLOCATIONS_PATH: ALLOC, MERKLE_OUT_PATH: MERKLE },
  stdio: "inherit",
});
console.log(`testnet tree: poolWei=${pool} → ${MERKLE}`);
