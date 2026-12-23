import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { concat, encodeFunctionData, encodePacked, getAddress, getCreate2Address, keccak256, pad, parseAbi, zeroAddress } from "viem";
import { loadRehearsalInputs, requireSettledTreasury, sweepOwners, validateRehearsalInputs } from "./rehearsal-inputs.mjs";

const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const inputs = json("release/mainnet-inputs.json");
const tree = json(".context/data/rewards/output/merkle.json");
const placeholder = { address: zeroAddress, owners: [], threshold: 2, saltNonce: "0" };

test("the selected Safe matches its original Ethereum factory setup", () => {
  const safe = inputs.sweepSafe;
  assert.equal(safe.address, "0xfc722228615A5ab06cBd390D5862305d0C93D9f9");
  assert.equal(safe.owners.length, 4);
  assert.equal(safe.threshold, 2);
  assert.equal(safe.chainSpecific, false);
  // Safe 1.5.0 createProxyWithNonce, block 26,678,704. The factory salt is
  // independent of the later transfer executed at Safe transaction nonce 0.
  const initializer = encodeFunctionData({
    abi: parseAbi(["function setup(address[],uint256,address,bytes,address,address,uint256,address)"]),
    functionName: "setup",
    args: [
      safe.owners, BigInt(safe.threshold), "0x900C7589200010D6C6eCaaE5B06EBe653bc2D82a",
      concat(["0xfe51f643", pad("0xEdd160fEBBD92E350D4D398fb636302fccd67C7e")]),
      "0x3EfCBb83A4A7AfcB4F68D501E2c2203a38be77f4", zeroAddress, 0n, "0x5afe7a11e7000000000000000000000000000000",
    ],
  });
  assert.equal(getCreate2Address({
    from: "0x14F2982D601c9458F93bd70B218933A6f8165e7b",
    salt: keccak256(encodePacked(["bytes32", "uint256"], [keccak256(initializer), BigInt(safe.saltNonce)])),
    bytecodeHash: "0x9dd695a8d96e2c0f6ede304e13cc2efe754fa353b7389a23340c9317113bc975",
  }), safe.address);
});

test("the rehearsal uses the reviewed 2-of-4 Safe and never substitutes a stand-in for it", () => {
  assert.equal(loadRehearsalInputs({}).standIn, false);
  assert.equal(loadRehearsalInputs({ REHEARSAL_INPUTS: "release/mainnet-inputs.json" }).standIn, false);
  assert.equal(inputs.sweepSafe.setupToL2, true);
  assert.equal(inputs.sweepSafe.paymentReceiver, "0x5afe7a11e7000000000000000000000000000000");
  assert.equal(inputs.sweepSafe.nonce, 1, "nonce 0 was the reviewed test transfer");
});

test("the release and every website payout agree with SNAP-01", () => {
  const preview = "apps/web/public/rewards-preview";
  const index = json(`${preview}/index.json`);
  assert.equal(index.provisional, false);
  assert.equal(index.treasury.block, 26_357_918);
  const tally = 50_164_767_062_052_652_280n - 10n ** 19n;
  const base = tally * 40n / 100n;
  const participation = tally * 30n / 100n;
  assert.equal(inputs.participationTotalWei, participation.toString());
  assert.equal(inputs.fundingTargetWei, (base + participation).toString());
  assert.equal(index.pools.baseWei, base.toString());
  assert.equal(index.pools.basePerPunkWei, (base / 10_000n).toString());
  assert.equal(index.pools.fundingTargetWei, inputs.fundingTargetWei);
  assert.equal(index.pools.participationTotalWei, inputs.participationTotalWei);
  assert.equal(index.merkleRoot, tree.root);
  assert.equal(tree.leafCount, 3016);
  assert.equal(index.recipientCount, tree.leafCount);

  const unverified = new Map(tree.leaves.map(({ address, amountWei }) => [address.toLowerCase(), amountWei]));
  for (const digit of "0123456789abcdef") {
    for (const [address, [amount]] of Object.entries(json(`${preview}/shards/${digit}.json`))) {
      assert.equal(address[2], digit);
      assert.equal(amount, unverified.get(address) ?? "0", address);
      unverified.delete(address);
    }
  }
  assert.equal(unverified.size, 0, "paid addresses missing from the site");
});

test("only the unconfigured default Safe may be replaced", () => {
  const draft = { ...inputs, sweepSafe: placeholder };
  assert.equal(validateRehearsalInputs(draft, tree, true), true);
  assert.throws(() => validateRehearsalInputs(draft, tree, false), /sweep Safe/);
  const owners = tree.leaves.slice(0, 3).map((leaf) => leaf.address);
  const partial = { ...draft, sweepSafe: { ...placeholder, owners } };
  assert.throws(() => validateRehearsalInputs(partial, tree, true), /sweep Safe/);
  const complete = { ...draft, sweepSafe: { ...placeholder, address: tree.leaves[3].address, owners } };
  assert.equal(validateRehearsalInputs(complete, tree, true), false);
  for (const change of [{ saltNonce: 0 }, { saltNonce: "-1" }, { saltNonce: (2n ** 256n).toString() }, { chainSpecific: "false" },
    { setupToL2: "true" }, { paymentReceiver: "0x5afe" }, { nonce: "1" }, { nonce: -1 }]) {
    const invalid = { ...complete, sweepSafe: { ...complete.sweepSafe, ...change } };
    assert.throws(() => validateRehearsalInputs(invalid, tree, false), /sweep Safe/);
  }
});

test("sweep owners keep their original setup order and Ethereum checksums", () => {
  const owners = [2, 0, 1].map((i) => getAddress(tree.leaves[i].address));
  assert.deepEqual(sweepOwners(owners.map((owner) => owner.toLowerCase())), owners);
  assert.throws(() => sweepOwners([owners[0], owners[0].toLowerCase(), owners[2]]), /distinct/);
  assert.throws(() => sweepOwners([owners[0], zeroAddress, owners[2]]), /nonzero/);
});

test("a configured sweep Safe requires settled treasury state before any simulation", () => {
  const target = BigInt(inputs.fundingTargetWei);
  const settled = { moduleEnabled: false, allowance: 0n, balance: target };
  requireSettledTreasury(settled, target);
  assert.throws(() => requireSettledTreasury({ ...settled, moduleEnabled: true }, target), /GOV-02/);
  requireSettledTreasury({ ...settled, allowance: 1n }, target);
  assert.throws(() => requireSettledTreasury({ ...settled, allowance: 1n, usdc: 1n }, target), /CON-04/);
  assert.throws(() => requireSettledTreasury({ ...settled, balance: target - 1n }, target), /funding target/);
});

test("a stand-in cannot hide a mismatched root, amount, chain or truncated tree", () => {
  const draft = { ...inputs, sweepSafe: placeholder };
  for (const change of [{ root: "0x" + "1".repeat(64) }, { poolWei: "1" }, { chainId: 11155111 }, { leaves: [] }]) {
    assert.throws(() => validateRehearsalInputs(draft, { ...tree, ...change }, true), /tree/);
  }
  assert.throws(() => validateRehearsalInputs({ ...draft, fundingTargetWei: "1" }, tree, true), /funding/);
});

test("CON-04 contains only the treasury's zero-value USDC allowance revocation", () => {
  const batch = json("release/safe-batches/con-04-revoke-cow-usdc.json");
  assert.equal(batch.chainId, "1");
  assert.equal(batch.meta.createdFromSafeAddress, "0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c");
  assert.equal(batch.transactions.length, 1);
  const [tx] = batch.transactions;
  assert.equal(tx.to, "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48");
  assert.equal(tx.value, "0");
  assert.equal(tx.data, encodeFunctionData({
    abi: parseAbi(["function approve(address spender, uint256 value) returns (bool)"]),
    functionName: "approve",
    args: ["0xc92e8bdf79f0507f65a392b0ab4667716bfe0110", 0n],
  }));
});
