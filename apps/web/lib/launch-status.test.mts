import assert from "node:assert/strict";
import { test } from "node:test";
import { fundingOf, resolveLaunchStatus, type Funding } from "./launch-status.ts";
import { phaseOf } from "./rewards-phase.ts";
import { resolveStageConfig } from "./stage.ts";

const mainnetReady = {
  NEXT_PUBLIC_SITE_STAGE: "mainnet",
  NEXT_PUBLIC_MAINNET_MIGRATION_ADDRESS: "0x49e629252049Df49E355C8Bc977c44186D9AF395",
  NEXT_PUBLIC_MAINNET_REWARDS: "0xce5D7f00eB7759C03973b785A9b46ca76B507885",
  NEXT_PUBLIC_MAINNET_RENDERER_ADDRESS: "0x18d68e939bc89a4eE5Ab33008E830D6798E0C142",
  NEXT_PUBLIC_MAINNET_MERKLE_URL: "https://example.org/merkle.json",
  NEXT_PUBLIC_MAINNET_RPC_URL: "https://example.org/rpc",
  NEXT_PUBLIC_MAINNET_FROM_BLOCK: "123456",
};

const testnetReady = {
  NEXT_PUBLIC_SITE_STAGE: "testnet",
  NEXT_PUBLIC_SEPOLIA_LEGACY: "0x1111111111111111111111111111111111111111",
  NEXT_PUBLIC_SEPOLIA_CURRENT: "0x2222222222222222222222222222222222222222",
  NEXT_PUBLIC_SEPOLIA_REWARDS: "0x3333333333333333333333333333333333333333",
  NEXT_PUBLIC_SEPOLIA_RENDERER: "0x4444444444444444444444444444444444444444",
  NEXT_PUBLIC_SEPOLIA_FROM_BLOCK: "1",
};

const FUNDINGS: Funding[] = ["unknown", "unfunded", "funded"];

const statusFor = (env: Record<string, string>, funding?: Funding) =>
  resolveLaunchStatus(resolveStageConfig(env), funding);

const clock = (start: bigint) =>
  phaseOf({ start, rewardWindow: BigInt(365 * 86400), latchWindow: BigInt(730 * 86400), now: BigInt(1_800_000_000) }).phase;

test("the content stage reads as not open and gates the app", () => {
  const status = statusFor({});

  assert.equal(status.phase, "preparing");
  assert.equal(status.migrationOpen, false);
  assert.ok(status.gate);
});

test("a configured build that is funded opens migration with no copy change", () => {
  const status = statusFor(mainnetReady, "funded");

  assert.equal(status.phase, "open");
  assert.equal(status.migrationOpen, true);
  assert.equal(status.gate, null);
  assert.equal(status.milestones.find((m) => m.state === "current")?.key, "migration");
});

test("a configured build does not claim migration is open until the distributor is funded", () => {
  for (const funding of ["unknown", "unfunded"] as const) {
    const status = statusFor(mainnetReady, funding);

    assert.equal(status.migrationOpen, false, funding);
    assert.doesNotMatch(status.summary, /is open/i, funding);
    assert.doesNotMatch(status.headline, /is open\./i, funding);
    assert.notEqual(status.migrateLabel, "Migrate your punks", funding);
    assert.equal(status.milestones.find((m) => m.state === "current")?.key, "deploy", funding);
    // The /migrate app shows its own unfunded step, so the page itself is not gated.
    assert.equal(status.gate, null, funding);
  }
});

test("server renders, which cannot read the chain, never claim migration is open", () => {
  assert.equal(statusFor(mainnetReady).migrationOpen, false);
});

test("funding follows the distributor clock /migrate uses: start 0 means not funded", () => {
  assert.equal(fundingOf(clock(BigInt(0))), "unfunded");
  assert.equal(fundingOf(clock(BigInt(1_790_000_000))), "funded");
  assert.equal(fundingOf(clock(BigInt(1_700_000_000))), "funded");
  assert.equal(fundingOf(null), "unknown");
});

test("a partial mainnet config stays closed whatever the chain says", () => {
  for (const funding of FUNDINGS) {
    const status = statusFor({ ...mainnetReady, NEXT_PUBLIC_MAINNET_RPC_URL: "" }, funding);

    assert.equal(status.phase, "unavailable");
    assert.equal(status.migrationOpen, false);
    assert.ok(status.gate);
  }
});

test("a testnet build reads exactly like mainnet in the same state", () => {
  for (const funding of FUNDINGS) {
    assert.deepEqual(statusFor(testnetReady, funding), statusFor(mainnetReady, funding), funding);
  }
  assert.deepEqual(statusFor({ NEXT_PUBLIC_SITE_STAGE: "testnet" }), statusFor({ ...mainnetReady, NEXT_PUBLIC_MAINNET_RPC_URL: "" }));
});

test("no stage shows visitors a testnet or a rehearsal", () => {
  const stages = [{}, { NEXT_PUBLIC_SITE_STAGE: "testnet" }, testnetReady, mainnetReady, { ...mainnetReady, NEXT_PUBLIC_MAINNET_RPC_URL: "" }];

  for (const env of stages) {
    for (const funding of FUNDINGS) {
      const { phase, ...copy } = statusFor(env, funding);
      assert.doesNotMatch(JSON.stringify(copy), /sepolia|testnet|rehears/i, phase);
    }
  }
});

test("every phase has exactly one current milestone, with done steps before it", () => {
  for (const env of [{}, { NEXT_PUBLIC_SITE_STAGE: "testnet" }, mainnetReady]) {
    for (const funding of FUNDINGS) {
      const states = statusFor(env, funding).milestones.map((m) => m.state);
      const current = states.indexOf("current");

      assert.equal(states.filter((s) => s === "current").length, 1);
      assert.ok(states.slice(0, current).every((s) => s === "done"));
      assert.ok(states.slice(current + 1).every((s) => s === "next"));
    }
  }
});

test("dated steps show their date once done", () => {
  const votes = statusFor({}).milestones.find((m) => m.key === "votes");

  assert.equal(votes?.when, "May 2026");
});

test("no milestone says the rewards are funded until the distributor is funded", () => {
  for (const funding of FUNDINGS) {
    for (const config of [{}, mainnetReady]) {
      const status = statusFor(config, funding);
      const claims = status.milestones.some(
        (m) => m.state !== "next" && /\bfunded\b/i.test(m.title) && !/funding next/i.test(m.title),
      );
      assert.equal(claims, status.phase === "open", `${status.phase}: ${status.milestones.map((m) => m.title).join(" / ")}`);
    }
  }
});
