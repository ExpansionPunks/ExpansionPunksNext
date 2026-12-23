import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { QueryClient, QueryObserver } from "@tanstack/query-core";
import { CHAIN_STATE, IMMUTABLE, readPolicy, refreshChainState } from "./read-policy.ts";

type Policy = (typeof readPolicy)[keyof typeof readPolicy];

/** A query the way a mounted hook holds it: an observer keeps it active. */
function mounted(client: QueryClient, queryKey: unknown[], policy: Policy, answer: () => unknown) {
  let reads = 0;
  const observer = new QueryObserver(client, {
    queryKey,
    ...policy,
    retry: false,
    queryFn: async () => {
      reads += 1;
      return answer();
    },
  });
  let unsubscribe = observer.subscribe(() => {});
  return {
    reads: () => reads,
    data: () => client.getQueryData(queryKey),
    unmount: () => unsubscribe(),
    remount: () => {
      unsubscribe = observer.subscribe(() => {});
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a confirmed transaction rereads every piece of chain state, however fresh", async () => {
  const client = new QueryClient();
  let legacy = [BigInt(10001), BigInt(10002)];
  let start = BigInt(0);
  const inventory = mounted(client, [CHAIN_STATE, "owned", 1, "0xme", "legacy"], readPolicy.wallet, () => legacy);
  const approval = mounted(client, [CHAIN_STATE, "migration", "approval", 1, "0xme"], readPolicy.wallet, () => true);
  const distributor = mounted(client, [CHAIN_STATE, "distributor", 1, "0xd"], readPolicy.distributor, () => start);
  const balances = mounted(client, [CHAIN_STATE, "rewards-wallet", 1, "0xd", "0xme"], readPolicy.wallet, () => BigInt(0));
  await settle();

  legacy = [BigInt(10002)];
  start = BigInt(1_800_000_000);
  await refreshChainState(client);

  for (const query of [inventory, approval, distributor, balances]) assert.equal(query.reads(), 2);
  assert.deepEqual(inventory.data(), [BigInt(10002)], "the migrated punk leaves the inventory");
  assert.equal(distributor.data(), BigInt(1_800_000_000), "funding shows up without a reload");
});

test("immutable reads survive a transaction untouched", async () => {
  const client = new QueryClient();
  const tokenUri = mounted(client, [IMMUTABLE, "tokenURI", 1, "0xt", 10001], readPolicy.immutable, () => "data:");
  const merkle = mounted(client, [IMMUTABLE, "participation-merkle", "/m.json"], readPolicy.immutable, () => ({}));
  await settle();

  await refreshChainState(client);
  await settle();

  assert.equal(tokenUri.reads(), 1);
  assert.equal(merkle.reads(), 1);
});

test("moving between pages reuses fresh state, and rereads it once stale", async () => {
  mock.timers.enable({ apis: ["Date"], now: 0 });
  try {
    const client = new QueryClient();
    const distributor = mounted(client, [CHAIN_STATE, "distributor", 1, "0xd"], readPolicy.distributor, () => BigInt(0));
    const inventory = mounted(client, [CHAIN_STATE, "owned", 1, "0xme", "legacy"], readPolicy.wallet, () => []);
    await settle();
    distributor.unmount();
    inventory.unmount();

    mock.timers.tick(30_000);
    distributor.remount();
    inventory.remount();
    await settle();
    assert.equal(distributor.reads(), 1, "the next page within five minutes shares the funding read");
    assert.equal(inventory.reads(), 1, "the wallet's punks are not reread within a minute");
    distributor.unmount();
    inventory.unmount();

    mock.timers.tick(5 * 60_000);
    distributor.remount();
    inventory.remount();
    await settle();
    assert.equal(distributor.reads(), 2);
    assert.equal(inventory.reads(), 2);
  } finally {
    mock.timers.reset();
  }
});
