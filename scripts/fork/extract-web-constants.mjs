// Extracts the constants apps/web actually ships into a JSON the fork suite can
// read, so the drift check compares against the real source rather than a
// duplicated literal.
//
// Usage: node scripts/fork/extract-web-constants.mjs

import fs from "node:fs";
import path from "node:path";

const SOURCE = "apps/web/lib/migration-contracts.ts";
const OUT = "test-output/fork/web-constants.json";

const src = fs.readFileSync(SOURCE, "utf8");

const batchMatch = src.match(/export const maxMigrationBatchSize\s*=\s*(\d+)/);
if (!batchMatch) throw new Error(`maxMigrationBatchSize not found in ${SOURCE}`);

// The wizard carries its own copy of the cap. Both are hand-maintained mirrors
// of the contract's MAX_BATCH_SIZE, so both are extracted and both are checked.
const SELECTION_SOURCE = "apps/web/components/holder/migration-selection.ts";
const selectionSrc = fs.readFileSync(SELECTION_SOURCE, "utf8");
const capMatch = selectionSrc.match(/export const MIGRATION_CAP\s*=\s*(\d+)/);
if (!capMatch) throw new Error(`MIGRATION_CAP not found in ${SELECTION_SOURCE}`);

// Function names the app calls, in the order it declares them.
const abiFunctions = [...src.matchAll(/name:\s*"([a-zA-Z0-9_]+)"/g)].map((m) => m[1]);

const required = ["setApprovalForAll", "migrate", "migrateBatch"];
for (const fn of required) {
  if (!abiFunctions.includes(fn)) {
    throw new Error(`${SOURCE} no longer declares ${fn}`);
  }
}

// An explicit gas limit would override estimation and can only be wrong when
// conditions change. Flag it if one ever appears.
const setsExplicitGas = /writeContract\(\{[^}]*\bgas\s*:/s.test(
  fs.readFileSync("apps/web/components/holder/useMigrationWizard.ts", "utf8"),
);

const out = {
  schema: 1,
  source: SOURCE,
  maxMigrationBatchSize: Number(batchMatch[1]),
  migrationCap: Number(capMatch[1]),
  abiFunctions,
  setsExplicitGas,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`wrote ${OUT}`);
console.log(`  maxMigrationBatchSize: ${out.maxMigrationBatchSize}`);
console.log(`  MIGRATION_CAP:         ${out.migrationCap}`);
console.log(`  setsExplicitGas:       ${out.setsExplicitGas}`);
