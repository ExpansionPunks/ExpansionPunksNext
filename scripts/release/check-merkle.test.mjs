import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import keccak256 from "keccak256";
import { MerkleTree } from "merkletreejs";

const CHECK = path.resolve("scripts/release/check-merkle.mjs");
const word = (v) => Buffer.from(BigInt(v).toString(16).padStart(64, "0"), "hex");
const leafOf = ({ address, amountWei }) =>
  keccak256(Buffer.concat([word(1), Buffer.from(address.slice(2), "hex"), word(amountWei)]));

function buildFixture(rawLeaves, overrides = {}) {
  const hashed = rawLeaves.map(leafOf);
  const tree = new MerkleTree(hashed, keccak256, { sortPairs: true });
  const root = tree.getHexRoot();
  const sum = rawLeaves.reduce((a, b) => a + BigInt(b.amountWei), 0n).toString();
  const leaves = rawLeaves.map((l, i) => ({
    ...l,
    proof: tree.getHexProof(hashed[i]),
  }));
  const merkle = { chainId: 1, root, poolWei: sum, leaves, ...(overrides.merkle ?? {}) };
  const inputs = {
    saltPreimage: "test/1",
    merkleRoot: root,
    participationTotalWei: sum,
    fundingTargetWei: (BigInt(sum) + 10_000n).toString(),
    sweepSafe: { address: "0x00000000000000000000000000000000005afe01", owners: [], threshold: 2, saltNonce: "0" },
    ...(overrides.inputs ?? {}),
  };
  return { merkle, inputs };
}

function runCheck({ merkle, inputs }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xpunks-check-merkle-"));
  try {
    const mPath = path.join(dir, "merkle.json");
    const iPath = path.join(dir, "inputs.json");
    fs.writeFileSync(mPath, JSON.stringify(merkle));
    fs.writeFileSync(iPath, JSON.stringify(inputs));
    return spawnSync("node", [CHECK, mPath, iPath], { encoding: "utf8" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const VALID_LEAVES = [
  { address: "0x0000000000000000000000000000000000000011", amountWei: "2000000000000000" },
  { address: "0x0000000000000000000000000000000000000022", amountWei: "3000000000000000" },
];

test("accepts a canonical bytes32[] fixture", () => {
  const res = runCheck(buildFixture(VALID_LEAVES));
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /PASS/);
});

test("rejects empty leaves", () => {
  const res = runCheck(buildFixture([], { merkle: { root: "0x", poolWei: "0" }, inputs: { merkleRoot: "0x", participationTotalWei: "0" } }));
  assert.notEqual(res.status, 0);
});

test("rejects address(0) and 0x...dEaD leaves", () => {
  for (const badAddr of [
    "0x0000000000000000000000000000000000000000",
    "0x000000000000000000000000000000000000dEaD",
  ]) {
    const res = runCheck(buildFixture([{ address: badAddr, amountWei: "2000000000000000" }, VALID_LEAVES[1]]));
    assert.notEqual(res.status, 0, `expected failure for ${badAddr}`);
    assert.match(res.stderr, /unclaimable/);
  }
});

test("rejects non-bytes32 proof formats (objects, unprefixed, short hex)", () => {
  const base = buildFixture(VALID_LEAVES);
  const p0 = base.merkle.leaves[0].proof[0];

  for (const badProof of [
    [{ position: "left", data: p0 }],
    [p0.slice(2)],
    [p0.slice(0, 65)],
  ]) {
    const f = structuredClone(base);
    f.merkle.leaves[0].proof = badProof;
    const res = runCheck(f);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /32-byte 0x hex/);
  }
});

test("rejects non-decimal poolWei and participationTotalWei", () => {
  const base = buildFixture(VALID_LEAVES);
  const hexTotal = `0x${BigInt(base.merkle.poolWei).toString(16)}`;
  const f1 = structuredClone(base);
  f1.merkle.poolWei = hexTotal;
  assert.notEqual(runCheck(f1).status, 0);

  const f2 = structuredClone(base);
  f2.inputs.participationTotalWei = ` ${base.inputs.participationTotalWei} `;
  assert.notEqual(runCheck(f2).status, 0);
});
