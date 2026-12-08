import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parsePreviewIndex, rewardPreview, shardEntryFor, shardKey } from "./rewards-preview.ts";

const publicDir = new URL("../public/rewards-preview/", import.meta.url);
const index = parsePreviewIndex(JSON.parse(readFileSync(new URL("index.json", publicDir), "utf8")));
const shard = (key: string) => JSON.parse(readFileSync(new URL(`shards/${key}.json`, publicDir), "utf8"));

test("the published preview parses and is marked final", () => {
  assert.equal(index.provisional, false);
  assert.equal(index.snapshot.block, 25_529_960);
  assert.equal(index.treasury.block, 26_357_918);
  assert.equal(index.recipientCount, 3_016);
  assert.equal(index.basePerPunkWei, 1_606_590_682_482_106n);
  assert.equal(index.rules.length, 17);
});

test("an address is looked up in the shard named by its first hex digit", () => {
  assert.equal(shardKey("0xABCDEF0000000000000000000000000000000000"), "a");
});

test("a paid wallet gets its estimate and the rules it earned points for", () => {
  const address = "0x0004b20cbd3629004354345cdc7f5dc33bc14b4a";
  const entry = shardEntryFor(shard(shardKey(address)), address);
  const preview = rewardPreview(index, entry, 2);
  assert.deepEqual(preview.participation, {
    kind: "estimate",
    amountWei: 2_744_011_739_194_787n,
    // ruleMask 380 = bits 2, 3, 4, 5, 6, 8
    rules: ["token_days", "diamond_hand", "held_1y", "held_2y", "held_3y", "held_through_bear"],
  });
  assert.deepEqual(preview.base, { perPunkWei: 1_606_590_682_482_106n, punks: 2, totalWei: 3_213_181_364_964_212n });
});

test("a wallet that scored but was pruned reads as below the minimum, not as no activity", () => {
  const address = "0x0000000010f2b03f9518f3c69603351e3aa3a764";
  const preview = rewardPreview(index, shardEntryFor(shard("0"), address), 0);
  assert.equal(preview.participation.kind, "below-minimum");
});

test("a wallet absent from its shard has no score", () => {
  const address = "0x0123456789012345678901234567890123456789";
  assert.equal(shardEntryFor(shard("0"), address), null);
  assert.deepEqual(rewardPreview(index, null, 0).participation, { kind: "not-scored" });
});

test("lookups ignore address case", () => {
  const address = "0x0004B20CBD3629004354345CDC7F5DC33BC14B4A";
  assert.ok(shardEntryFor(shard("0"), address));
});

test("an index with an unknown schema is rejected", () => {
  assert.throws(() => parsePreviewIndex({ schema: "something-else/1" }));
});
