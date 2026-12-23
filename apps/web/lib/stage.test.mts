import assert from "node:assert/strict";
import { test } from "node:test";
import { MAINNET_LEGACY_ADDRESS, matchesDistributorToken, resolveStageConfig } from "./stage.ts";

const configuredSepolia = {
  NEXT_PUBLIC_SITE_STAGE: "testnet",
  NEXT_PUBLIC_SEPOLIA_LEGACY: "0x1111111111111111111111111111111111111111",
  NEXT_PUBLIC_SEPOLIA_CURRENT: "0x2222222222222222222222222222222222222222",
  NEXT_PUBLIC_SEPOLIA_REWARDS: "0x3333333333333333333333333333333333333333",
  NEXT_PUBLIC_SEPOLIA_RENDERER: "0x4444444444444444444444444444444444444444",
  NEXT_PUBLIC_SEPOLIA_FROM_BLOCK: "123456",
} satisfies NodeJS.ProcessEnv;

test("content is the safe default", () => {
  const config = resolveStageConfig({});

  assert.equal(config.stage, "content");
  assert.equal(config.walletEnabled, false);
  assert.equal(config.migrationEnabled, false);
});

test("testnet fails closed without a complete fresh deployment", () => {
  const config = resolveStageConfig({ NEXT_PUBLIC_SITE_STAGE: "testnet" });

  assert.equal(config.stage, "testnet");
  assert.equal(config.walletEnabled, false);
  assert.equal(config.migrationEnabled, false);
  assert.equal(config.legacy, undefined);
  assert.equal(config.current, undefined);
  assert.equal(config.rewards, undefined);
  assert.equal(config.renderer, undefined);
  assert.equal(config.rewardsMerkleUrl, undefined);
});

test("testnet opens only with all deployment coordinates", () => {
  const config = resolveStageConfig(configuredSepolia);

  assert.equal(config.walletEnabled, true);
  assert.equal(config.migrationEnabled, true);
  assert.equal(config.legacy?.address, configuredSepolia.NEXT_PUBLIC_SEPOLIA_LEGACY);
  assert.equal(config.current?.address, configuredSepolia.NEXT_PUBLIC_SEPOLIA_CURRENT);
  assert.equal(config.rewards, configuredSepolia.NEXT_PUBLIC_SEPOLIA_REWARDS);
  assert.equal(config.renderer, configuredSepolia.NEXT_PUBLIC_SEPOLIA_RENDERER);
  assert.equal(config.rewardsMerkleUrl, "/rewards/testnet-merkle.json");
});

test("an invalid testnet deployment block keeps the rehearsal closed", () => {
  const config = resolveStageConfig({
    ...configuredSepolia,
    NEXT_PUBLIC_SEPOLIA_FROM_BLOCK: "0",
  });

  assert.equal(config.walletEnabled, false);
  assert.equal(config.migrationEnabled, false);
});

const mainnet = {
  NEXT_PUBLIC_SITE_STAGE: "mainnet",
  NEXT_PUBLIC_MAINNET_MIGRATION_ADDRESS: "0x49e629252049Df49E355C8Bc977c44186D9AF395",
  NEXT_PUBLIC_MAINNET_REWARDS: "0xce5D7f00eB7759C03973b785A9b46ca76B507885",
  NEXT_PUBLIC_MAINNET_RENDERER_ADDRESS: "0x18d68e939bc89a4eE5Ab33008E830D6798E0C142",
  NEXT_PUBLIC_MAINNET_FROM_BLOCK: "26357918",
  NEXT_PUBLIC_MAINNET_MERKLE_URL: "https://example.org/merkle.json",
  NEXT_PUBLIC_MAINNET_RPC_URL: "https://example.org/rpc",
} as const;
const zero = "0x0000000000000000000000000000000000000000";

test("mainnet does not enable migration with missing, placeholder or reused coordinates", () => {
  assert.equal(resolveStageConfig(mainnet).migrationEnabled, true);
  for (const key of Object.keys(mainnet)) {
    assert.equal(resolveStageConfig({ ...mainnet, [key]: "" }).migrationEnabled, false, key);
  }
  for (const key of ["NEXT_PUBLIC_MAINNET_MIGRATION_ADDRESS", "NEXT_PUBLIC_MAINNET_REWARDS", "NEXT_PUBLIC_MAINNET_RENDERER_ADDRESS"]) {
    for (const address of [zero, "0x000000000000000000000000000000000000dEaD", MAINNET_LEGACY_ADDRESS]) {
      assert.equal(resolveStageConfig({ ...mainnet, [key]: address }).migrationEnabled, false, key);
    }
  }
  assert.equal(resolveStageConfig({ ...mainnet, NEXT_PUBLIC_MAINNET_REWARDS: mainnet.NEXT_PUBLIC_MAINNET_RENDERER_ADDRESS }).migrationEnabled, false);
});

test("mainnet migration needs exactly the deployed contracts, whatever the env says", () => {
  assert.equal(resolveStageConfig(mainnet).migrationEnabled, true);
  const lower = Object.fromEntries(Object.entries(mainnet).map(([k, v]) => [k, k.endsWith("ADDRESS") || k.endsWith("REWARDS") ? v.toLowerCase() : v]));
  assert.equal(resolveStageConfig(lower).migrationEnabled, true, "case does not matter");
  for (const key of ["NEXT_PUBLIC_MAINNET_MIGRATION_ADDRESS", "NEXT_PUBLIC_MAINNET_REWARDS", "NEXT_PUBLIC_MAINNET_RENDERER_ADDRESS"]) {
    const config = resolveStageConfig({ ...mainnet, [key]: "0x2222222222222222222222222222222222222222" });
    assert.equal(config.migrationEnabled, false, key);
  }
});

test("the mainnet RPC must be HTTPS, or a node on this machine for fork testing", () => {
  for (const url of ["http://127.0.0.1:8545", "http://localhost:8545"]) {
    assert.equal(resolveStageConfig({ ...mainnet, NEXT_PUBLIC_MAINNET_RPC_URL: url }).migrationEnabled, true, url);
  }
  for (const url of ["http://example.org/rpc", "http://127.0.0.1.example.org/rpc", "ws://127.0.0.1:8545"]) {
    assert.equal(resolveStageConfig({ ...mainnet, NEXT_PUBLIC_MAINNET_RPC_URL: url }).migrationEnabled, false, url);
  }
});

test("after funding the configured approval target must be the distributor's token", () => {
  const config = resolveStageConfig(mainnet);
  const token = mainnet.NEXT_PUBLIC_MAINNET_MIGRATION_ADDRESS;
  assert.equal(matchesDistributorToken(config, BigInt(0), zero), true);
  assert.equal(matchesDistributorToken(config, BigInt(0), token), false);
  assert.equal(matchesDistributorToken(config, BigInt(1), zero), false);
  assert.equal(matchesDistributorToken(config, BigInt(1), MAINNET_LEGACY_ADDRESS), false);
  assert.equal(matchesDistributorToken(config, BigInt(1), token), true);
});
