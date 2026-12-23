// Phase 4a: build the participation-reward Merkle tree from allocations.json.
//
// Leaf = keccak256(abi.encodePacked(uint256 chainId, address, uint256 amount)) —
// 32-byte big-endian chainId + 20-byte address + 32-byte big-endian amount,
// single-hashed. Sorted pairs, so it verifies directly with OpenZeppelin
// `MerkleProof.verify` in the claim contract. Emits the root + a proof for
// every wallet.
//
// Usage: node scripts/rewards/build-merkle.mjs
// Testnet: CHAIN_ID=11155111 node scripts/rewards/build-merkle.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MerkleTree } from "merkletreejs";
import keccak256 from "keccak256";

// Domain-binding chain id baked into every leaf (F401). Mainnet = 1.
// Override for testnets via CHAIN_ID env var.
const CHAIN_ID = BigInt(process.env.CHAIN_ID ?? "1");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, "..", "..", ".context", "data", "rewards");
const ALLOCATIONS = process.env.ALLOCATIONS_PATH ?? path.join(DATA, "output", "allocations.json");
const OUT = process.env.MERKLE_OUT_PATH ?? path.join(DATA, "output", "merkle.json");

function leaf(address, amountWei) {
  const addr = Buffer.from(address.replace(/^0x/, ""), "hex");
  if (addr.length !== 20) throw new Error(`bad address: ${address}`);
  const chain32 = Buffer.alloc(32);
  let cv = CHAIN_ID;
  for (let i = 31; i >= 0; i--) {
    chain32[i] = Number(cv & 0xffn);
    cv >>= 8n;
  }
  if (cv !== 0n) throw new Error(`CHAIN_ID overflows uint256: ${CHAIN_ID}`);
  const amt = Buffer.alloc(32);
  let v = BigInt(amountWei);
  for (let i = 31; i >= 0; i--) {
    amt[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  if (v !== 0n) throw new Error(`amount overflows uint256: ${amountWei}`);
  return keccak256(Buffer.concat([chain32, addr, amt]));
}

function main() {
  const alloc = JSON.parse(fs.readFileSync(ALLOCATIONS, "utf8"));
  // Assert no zero amounts in the raw allocations (zeros indicate a pipeline bug).
  const zeroAddrs = Object.entries(alloc.allocations).filter(([, w]) => BigInt(w) === 0n);
  if (zeroAddrs.length > 0) {
    throw new Error(`${zeroAddrs.length} zero-amount allocation(s) found — pipeline bug:\n${zeroAddrs.map(([a]) => a).join("\n")}`);
  }

  const entries = Object.entries(alloc.allocations).filter(([, w]) => BigInt(w) > 0n);

  // Assert no duplicate addresses.
  const addrSet = new Set(entries.map(([a]) => a.toLowerCase()));
  if (addrSet.size !== entries.length) {
    throw new Error(`Duplicate addresses in allocations (${entries.length} entries, ${addrSet.size} unique)`);
  }

  // Assert sum of all leaf amounts == poolWei.
  const sumWei = entries.reduce((acc, [, w]) => acc + BigInt(w), 0n);
  const poolWei = BigInt(alloc.poolWei);
  if (sumWei !== poolWei) {
    throw new Error(`sum(leaves) ${sumWei} != poolWei ${alloc.poolWei} (delta: ${sumWei - poolWei})`);
  }

  const leaves = entries.map(([addr, wei]) => leaf(addr, wei));
  const tree = new MerkleTree(leaves, keccak256, { sortPairs: true });
  const root = "0x" + tree.getRoot().toString("hex");

  if (CHAIN_ID > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("CHAIN_ID cannot be represented as an exact JSON number");
  }

  const out = {
    format: "keccak256(abi.encodePacked(uint256 chainId, address, uint256))",
    chainId: Number(CHAIN_ID),
    sortPairs: true,
    root,
    poolWei: alloc.poolWei,
    leafCount: entries.length,
    leaves: entries.map(([addr, wei], i) => ({
      address: addr,
      amountWei: wei,
      proof: tree.getHexProof(leaves[i]),
    })),
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");

  // Self-check: every proof verifies against the root.
  let ok = 0;
  for (let i = 0; i < leaves.length; i++) {
    if (tree.verify(tree.getProof(leaves[i]), leaves[i], tree.getRoot())) ok++;
  }
  console.log(`  root: ${root}`);
  console.log(`  leaves: ${entries.length}, proofs verified: ${ok}/${entries.length}`);
  console.log(`  wrote ${OUT}`);
  if (ok !== entries.length) process.exit(1);
}

main();
