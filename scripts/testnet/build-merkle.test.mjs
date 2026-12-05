import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const SCRIPT = path.join(ROOT, "scripts", "rewards", "build-merkle.mjs");
const MAINNET_OUT = path.join(ROOT, ".context", "data", "rewards", "output", "merkle.json");

test("honors ALLOCATIONS_PATH + MERKLE_OUT_PATH and never touches mainnet merkle.json", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "merkle-"));
  try {
    const alloc = path.join(tmp, "allocations.json");
    const out = path.join(tmp, "merkle.json");
    // Two deterministic anvil addresses with tiny amounts.
    fs.writeFileSync(alloc, JSON.stringify({
      poolWei: "3",
      allocations: {
        "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266": "1",
        "0x70997970C51812dc3A010C7d01b50e0d17dc79C8": "2",
      },
    }));

    const mainnetBefore = fs.existsSync(MAINNET_OUT) ? fs.readFileSync(MAINNET_OUT) : null;

    execFileSync("node", [SCRIPT], {
      env: { ...process.env, CHAIN_ID: "11155111", ALLOCATIONS_PATH: alloc, MERKLE_OUT_PATH: out },
      cwd: ROOT,
    });

    const tree = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.equal(tree.leafCount, 2);
    assert.match(tree.root, /^0x[0-9a-fA-F]{64}$/);

    // Mainnet tree must be untouched.
    const mainnetAfter = fs.existsSync(MAINNET_OUT) ? fs.readFileSync(MAINNET_OUT) : null;
    assert.deepEqual(mainnetAfter, mainnetBefore, "mainnet merkle.json must not change");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
