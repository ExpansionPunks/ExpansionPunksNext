import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDate, formatDeadline, formatEth } from "./display-format.ts";

test("ETH reads to six decimals with trailing zeros dropped", () => {
  assert.equal(formatEth(1_584_080_234_152_715n), "0.001584");
  assert.equal(formatEth(25n * 1_584_080_234_152_715n), "0.039602");
  assert.equal(formatEth(10n ** 18n), "1");
  assert.equal(formatEth(0n), "0");
});

test("ETH rounds half up at the last shown place", () => {
  assert.equal(formatEth(1_500_000_000_000n), "0.000002");
  assert.equal(formatEth(1_499_999_999_999n), "0.000001");
});

test("large amounts are grouped the en-US way", () => {
  assert.equal(formatEth(27_721_404_097_672_518_324n * 100n), "2,772.14041");
});

test("dates are en-US and UTC whatever the visitor's locale", () => {
  // 2026-07-14T09:23:11Z, the participation snapshot.
  assert.equal(formatDate(1_784_020_991), "July 14, 2026");
  assert.equal(formatDeadline(1_784_020_991), "July 14, 2026 at 09:23 UTC");
});
