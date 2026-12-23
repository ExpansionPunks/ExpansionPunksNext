// Rebuilds the participation root from a published merkle.json and checks it against
// release/mainnet-inputs.json: same root, leaves summing exactly to participationTotalWei,
// chain id 1, one positive leaf per well-formed address, and every published proof valid.
//
//   node scripts/release/check-merkle.mjs [merkle.json] [mainnet-inputs.json]

import fs from "node:fs";
import { MerkleTree } from "merkletreejs";
import keccak256 from "keccak256";

const merklePath = process.argv[2] ?? ".context/data/rewards/output/merkle.json";
const inputsPath = process.argv[3] ?? "release/mainnet-inputs.json";
const tree = JSON.parse(fs.readFileSync(merklePath, "utf8"));
const inputs = JSON.parse(fs.readFileSync(inputsPath, "utf8"));

const word = (value) => Buffer.from(BigInt(value).toString(16).padStart(64, "0"), "hex");
const leafOf = ({ address, amountWei }) =>
  keccak256(Buffer.concat([word(tree.chainId), Buffer.from(address.slice(2), "hex"), word(amountWei)]));

const failures = [];
const check = (ok, message) => ok || failures.push(message);
const report = () => {
  if (!failures.length) return;
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  process.exit(1);
};

const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
const DECIMAL_RE = /^[0-9]+$/;
const UNCLAIMABLE = new Set([
  "0x0000000000000000000000000000000000000000",
  "0x000000000000000000000000000000000000dead",
]);

check(tree.chainId === 1, `chainId is ${tree.chainId}, not 1`);
check(typeof tree.root === "string" && BYTES32_RE.test(tree.root), `merkle.json root ${tree.root} is not a 32-byte 0x hex string`);
check(typeof inputs.merkleRoot === "string" && BYTES32_RE.test(inputs.merkleRoot), `inputs merkleRoot ${inputs.merkleRoot} is not a 32-byte 0x hex string`);
check(typeof tree.poolWei === "string" && DECIMAL_RE.test(tree.poolWei), `merkle.json poolWei ${tree.poolWei} is not a decimal integer string`);
check(
  typeof inputs.participationTotalWei === "string" && DECIMAL_RE.test(inputs.participationTotalWei),
  `inputs participationTotalWei ${inputs.participationTotalWei} is not a decimal integer string`,
);
check(Array.isArray(tree.leaves) && tree.leaves.length > 0, "merkle.json leaves must be a non-empty array");
report();

// The distributor pays each address once, so a second leaf for the same address is
// unclaimable, and a zero leaf is a proof that pays nothing.
const seen = new Set();
tree.leaves.forEach(({ address, amountWei, proof }, i) => {
  const isAddress = typeof address === "string" && /^0x[0-9a-fA-F]{40}$/.test(address);
  check(isAddress, `leaf ${i}: address ${address} is not 0x plus 20 bytes of hex`);
  if (isAddress) {
    const lower = address.toLowerCase();
    check(!UNCLAIMABLE.has(lower), `leaf ${i}: address ${address} is unclaimable`);
    check(!seen.has(lower), `leaf ${i}: duplicate address ${address}`);
    seen.add(lower);
  }
  const isAmount = typeof amountWei === "string" && DECIMAL_RE.test(amountWei);
  check(isAmount && BigInt(amountWei) > 0n && BigInt(amountWei) < 2n ** 256n, `leaf ${i}: amountWei ${amountWei} is not a positive uint256 decimal`);
  const validProof = Array.isArray(proof) && proof.every((item) => typeof item === "string" && BYTES32_RE.test(item));
  check(validProof, `leaf ${i}: proof must be an array of 32-byte 0x hex strings`);
});
report();

const leaves = tree.leaves.map(leafOf);
const rebuilt = new MerkleTree(leaves, keccak256, { sortPairs: true });
const root = rebuilt.getHexRoot();
const sum = tree.leaves.reduce((total, leaf) => total + BigInt(leaf.amountWei), 0n);
check(root === tree.root, `rebuilt root ${root} differs from merkle.json root ${tree.root}`);
check(sum === BigInt(tree.poolWei), `leaves sum to ${sum}, merkle.json poolWei is ${tree.poolWei}`);
check(root === inputs.merkleRoot.toLowerCase(), `inputs merkleRoot ${inputs.merkleRoot} differs from ${root}`);
check(sum === BigInt(inputs.participationTotalWei), `inputs participationTotalWei ${inputs.participationTotalWei} differs from ${sum}`);
const badProofs = tree.leaves.filter((leaf, i) => !rebuilt.verify(leaf.proof, leaves[i], root)).length;
check(badProofs === 0, `${badProofs} published proofs do not verify`);

console.log(`leaves ${tree.leaves.length}, root ${root}, sum ${sum} wei`);
report();
console.log("PASS: merkle.json matches the release inputs");
