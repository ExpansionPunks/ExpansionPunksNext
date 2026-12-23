// Proves the catalogue's filter counts against the source data, independently:
// token-metadata.json carries each punk's type, skin, attribute count and named
// traits, and token-traits.json its layer files. Neither is read by catalogue.ts.
// Run: node --test --experimental-strip-types apps/web/components/collection/catalogue.test.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  TOKEN_MIN,
  buildCatalogue,
  describeSelection,
  evaluate,
  selectionFromParams,
  selectionToParams,
  summarizeDimensions,
  tokenAttributes,
  type CatalogueData,
  type Selection,
} from "./catalogue.ts";

const root = new URL("../../../../", import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), "utf-8"));

const data: CatalogueData = read("apps/web/public/collection/catalogue.json");
const metadata: Record<string, Meta> = read(".context/data/token-metadata.json").tokens;
const traits: Record<string, string[]> = read(".context/data/token-traits.json").tokens;

type Meta = { type: string; skinTone: string; attributeCount: string; traits: Record<string, string> };

const catalogue = buildCatalogue(data);
const dimension = (key: string) => {
  const found = catalogue.dimensions.find((d) => d.key === key);
  assert.ok(found, `dimension ${key}`);
  return found;
};
const option = (key: string, label: string) => {
  const found = dimension(key).options.find((o) => o.label === label);
  assert.ok(found, `${key}: ${label}`);
  return found.value;
};

type Fact = { type: string; skin: string; count: number; traits: Map<string, string> };
const facts: Fact[] = Array.from({ length: 10000 }, (_, t) => {
  const meta = metadata[String(TOKEN_MIN + t)];
  const named = new Map(Object.entries(meta.traits).filter(([category]) => category !== "Face"));
  return { type: meta.type, skin: meta.skinTone, count: Number.parseInt(meta.attributeCount, 10), traits: named };
});

test("option totals equal the metadata's own counts", () => {
  const tally = (pick: (fact: Fact) => string[]) => {
    const out = new Map<string, number>();
    for (const fact of facts) for (const key of pick(fact)) out.set(key, (out.get(key) ?? 0) + 1);
    return out;
  };
  const types = tally((f) => [f.type]);
  for (const o of dimension("type").options) assert.equal(o.total, types.get(o.label), `type ${o.label}`);
  assert.equal(dimension("type").options.reduce((sum, o) => sum + o.total, 0), 10000);

  const skins = tally((f) => [f.skin]);
  for (const o of dimension("skin").options) assert.equal(o.total, skins.get(o.label), `skin ${o.label}`);

  const counts = tally((f) => [String(f.count)]);
  for (const o of dimension("attributes").options) assert.equal(o.total, counts.get(o.slug), `count ${o.slug}`);

  const named = tally((f) => [...f.traits].map(([category, name]) => `${category}|${name}`));
  let options = 0;
  for (const d of catalogue.dimensions.slice(3)) {
    for (const o of d.options) {
      options += 1;
      assert.equal(o.total, named.get(`${d.label}|${o.label}`), `${d.label} ${o.label}`);
    }
  }
  assert.equal(options, named.size, "every named trait is a filter option");
});

test("each punk's attributes match its metadata and its layer files", () => {
  for (let t = 0; t < 10000; t++) {
    const id = TOKEN_MIN + t;
    const attributes = tokenAttributes(data, id).map((a) => data.attributes[a]);
    const fromCatalogue = attributes.map((a) => `${data.categories[a.category]}|${a.name}`).sort();
    const fromMeta = [...facts[t].traits].map(([category, name]) => `${category}|${name}`).sort();
    assert.deepEqual(fromCatalogue, fromMeta, `#${id}`);
    assert.equal(attributes.length, facts[t].count, `#${id} count`);
    const files = data.tokens.layers[t].map((index) => data.layers[index].file);
    assert.deepEqual(files, traits[String(id)], `#${id} layers`);
  }
});

function bruteForce(where: (fact: Fact) => boolean) {
  return facts.filter(where).length;
}

const cases: { name: string; params: string; where: (fact: Fact) => boolean }[] = [
  { name: "Male with a tiara", params: "type=male&hair=tiara", where: (f) => f.type === "Male" && f.traits.get("Hair") === "Tiara" },
  {
    name: "Female with a top hat or cowboy hat",
    params: "type=female&hair=cowboy-hat,top-hat",
    where: (f) => f.type === "Female" && ["Top Hat", "Cowboy Hat"].includes(f.traits.get("Hair") ?? ""),
  },
  {
    name: "Dark skin, 3 attributes, any shades",
    params: "skin=dark&attributes=3&eyes=big-shades,classic-shades,regular-shades,small-shades",
    where: (f) => f.skin === "Dark" && f.count === 3 && /Shades$/.test(f.traits.get("Eyes") ?? ""),
  },
  { name: "Non-Binary with an earring", params: "type=non-binary&ear=earring", where: (f) => f.type === "Non-Binary" && f.traits.has("Ear") },
  { name: "Alien", params: "type=alien", where: (f) => f.type === "Alien" },
];

test("filtered counts and facets equal a brute-force count", () => {
  const summaries = summarizeDimensions(catalogue);
  for (const c of cases) {
    const selection = selectionFromParams(summaries, new URLSearchParams(c.params));
    assert.equal(selectionToParams(summaries, selection).toString().replace(/%2C/g, ","), c.params, `${c.name} round-trips`);
    const result = evaluate(catalogue, selection);
    const expected = bruteForce(c.where);
    assert.equal(result.count, expected, c.name);
    assert.equal(result.matches.reduce((sum, m) => sum + m, 0), expected, `${c.name} mask`);
    console.log(`${describeSelection(summaries, selection, result.count)}  (brute force ${expected})`);
  }

  const selection: Selection = { type: [option("type", "Male")], hair: [option("hair", "Tiara")] };
  const { facets } = evaluate(catalogue, selection);
  for (const o of dimension("type").options) {
    assert.equal(facets.type[o.value], bruteForce((f) => f.type === o.label && f.traits.get("Hair") === "Tiara"), `type facet ${o.label}`);
  }
  for (const o of dimension("eyes").options) {
    const expected = bruteForce((f) => f.type === "Male" && f.traits.get("Hair") === "Tiara" && f.traits.get("Eyes") === o.label);
    assert.equal(facets.eyes[o.value], expected, `eyes facet ${o.label}`);
  }
});
