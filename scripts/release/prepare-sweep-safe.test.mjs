import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeFunctionData, pad, parseAbi, zeroAddress } from "viem";
import { prepareSweepSafe, simulateSweepSafe } from "./prepare-sweep-safe.mjs";

const owners = ["11", "12", "13"].map((n) => "0x" + n.padStart(40, "0"));
const plan = prepareSweepSafe(owners);
const abi = parseAbi([
  "function createProxyWithNonce(address,bytes,uint256)",
  "function setup(address[],uint256,address,bytes,address,address,uint256,address)",
]);

test("the unsigned sweep setup preserves owner order and has no helper, payment or payment receiver", () => {
  const outer = decodeFunctionData({ abi, data: plan.data });
  assert.equal(outer.functionName, "createProxyWithNonce");
  assert.equal(outer.args[0], "0xFf51A5898e281Db6DfC7855790607438dF2ca44b");
  assert.equal(outer.args[2], 0n);
  const inner = decodeFunctionData({ abi, data: outer.args[1] });
  assert.equal(inner.functionName, "setup");
  assert.deepEqual(inner.args, [owners, 2n, zeroAddress, "0x", "0x3EfCBb83A4A7AfcB4F68D501E2c2203a38be77f4", zeroAddress, 0n, zeroAddress]);
  // Independently computed from the 438-byte Safe 1.5.0 proxy creation code.
  assert.equal(plan.sweepSafe.address, "0x02810df039CDd3D9614210Bf448135c85d06Ec1d");
  assert.notEqual(prepareSweepSafe([...owners].reverse()).sweepSafe.address, plan.sweepSafe.address);
});

test("owner mistakes are rejected before calling any RPC", () => {
  for (const invalid of ["0xabc", owners[0], zeroAddress, "0x" + "1".padStart(40, "0"), "0x" + "dead".padStart(40, "0")]) {
    assert.throws(() => prepareSweepSafe([owners[0], owners[1], invalid]));
  }
  assert.throws(() => prepareSweepSafe([...owners, owners[0]]));
  assert.throws(() => prepareSweepSafe(owners.slice(0, 2)));
});

test("the factory simulation must return the predicted address on Ethereum at a single block", async () => {
  const client = {
    getChainId: async () => 1,
    getBlockNumber: async () => 123n,
    getCode: async (request) => {
      assert.deepEqual(request, { address: plan.sweepSafe.address, blockNumber: 123n });
    },
    call: async (request) => {
      assert.deepEqual(request, { to: "0x14F2982D601c9458F93bd70B218933A6f8165e7b", data: plan.data, blockNumber: 123n });
      return { data: pad(plan.sweepSafe.address) };
    },
  };
  const result = await simulateSweepSafe(client, plan);
  assert.deepEqual(result, { simulatedAtBlock: "123", unsignedTransaction: { to: plan.factory, data: plan.data, value: "0" } });
  await assert.rejects(simulateSweepSafe({ ...client, getChainId: async () => 10 }, plan), /mainnet/);
  await assert.rejects(simulateSweepSafe({ ...client, getCode: async () => "0x1234" }, plan), /already deployed/);
  await assert.rejects(simulateSweepSafe({ ...client, call: async () => ({ data: pad(zeroAddress) }) }, plan), /disagrees/);
});
