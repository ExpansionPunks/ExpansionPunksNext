import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const GEN = path.join(ROOT, "scripts", "testnet", "build-testnet-tree.mjs");
const EXAMPLE = path.join(ROOT, "script", "testnet", "testers.example.json");
const COMMITTED_DIR = path.join(ROOT, ".context", "data", "rewards", "output", "testnet");

test("generates a testnet tree from the roster with summed poolWei", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "xpunks-testnet-tree-"));
  try {
    execFileSync("node", [GEN], {
      env: { ...process.env, TESTERS_PATH: EXAMPLE, TESTNET_OUT_DIR: tmpDir },
      cwd: ROOT,
    });

    const alloc = JSON.parse(fs.readFileSync(path.join(tmpDir, "allocations.json"), "utf8"));
    assert.equal(alloc.poolWei, "15000000000000000");
    assert.equal(Object.keys(alloc.allocations).length, 2);

    const tree = JSON.parse(fs.readFileSync(path.join(tmpDir, "merkle.json"), "utf8"));
    assert.equal(tree.leafCount, 2);
    assert.equal(tree.poolWei, "15000000000000000");
    assert.match(tree.root, /^0x[0-9a-fA-F]{64}$/);

    // Assert temp outputs are byte-identical to committed fixtures
    const tmpAlloc = fs.readFileSync(path.join(tmpDir, "allocations.json"));
    const committedAlloc = fs.readFileSync(path.join(COMMITTED_DIR, "allocations.json"));
    assert.deepEqual(tmpAlloc, committedAlloc, "allocations.json must be byte-identical to committed fixture");

    const tmpMerkle = fs.readFileSync(path.join(tmpDir, "merkle.json"));
    const committedMerkle = fs.readFileSync(path.join(COMMITTED_DIR, "merkle.json"));
    assert.deepEqual(tmpMerkle, committedMerkle, "merkle.json must be byte-identical to committed fixture");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("rejects a roster with a duplicate address", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "xpunks-testnet-tree-"));
  try {
    const dupRoster = path.join(tmpDir, "dup-roster.json");
    fs.writeFileSync(dupRoster, JSON.stringify({
      testers: [
        { address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", participationAmountWei: "1000000000000000" },
        { address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", participationAmountWei: "2000000000000000" },
      ],
    }));
    assert.throws(() =>
      execFileSync("node", [GEN], {
        env: { ...process.env, TESTERS_PATH: dupRoster, TESTNET_OUT_DIR: tmpDir },
        cwd: ROOT,
        stdio: "pipe",
      })
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("rejects a roster with a zero or non-positive amount", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "xpunks-testnet-tree-"));
  try {
    const zeroRoster = path.join(tmpDir, "zero-roster.json");
    fs.writeFileSync(zeroRoster, JSON.stringify({
      testers: [
        { address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", participationAmountWei: "0" },
      ],
    }));
    assert.throws(() =>
      execFileSync("node", [GEN], {
        env: { ...process.env, TESTERS_PATH: zeroRoster, TESTNET_OUT_DIR: tmpDir },
        cwd: ROOT,
        stdio: "pipe",
      })
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
