// The collection as data: who each punk is, which layers draw it, and how the
// 10,000 split along every filterable dimension. Built from
// public/collection/catalogue.json (scripts/build-collection-data.py), whose
// trait names and categories are read from the deployed RendererV2 art blob.
// Dependency-free so the server pages, the client map, and node:test share it.

export const TOKEN_MIN = 10000;
export const TOKEN_COUNT = 10000;
export const GRID = 100;
export const CATALOGUE_URL = "/collection/catalogue.json";
export const ATLAS_24_URL = "/collection/atlas-24.png";
export const ATLAS_12_URL = "/collection/atlas-12.webp";

export type LayerData =
  | { file: string; role: "base"; skin: number; sex: "uf" | "um" }
  | { file: string; role: "implicit" }
  | { file: string; role: "attribute"; attribute: number };

export type AttributeData = { name: string; category: number; slug: string; layers: number[] };

export type CatalogueData = {
  types: string[];
  skins: string[];
  categories: string[];
  layers: LayerData[];
  attributes: AttributeData[];
  tokens: { type: number[]; layers: number[][] };
  provenance: { asOfBlock: number; transfers: number };
};

export type DimensionKey = string;

export type DimensionOption = { value: number; slug: string; label: string; total: number };

/** One filter group. Every punk has at most one value per dimension (-1 = none). */
export type Dimension = {
  key: DimensionKey;
  label: string;
  options: DimensionOption[];
  valueOf: Int16Array;
};

/** A dimension without its per-token column, small enough to pass as props. */
export type DimensionSummary = Omit<Dimension, "valueOf">;

export type Catalogue = {
  data: CatalogueData;
  dimensions: Dimension[];
  typeDimension: Dimension;
  countDimension: Dimension;
  attributeTotals: number[];
};

export type Selection = Partial<Record<DimensionKey, number[]>>;

const number = new Intl.NumberFormat("en-US");

export function formatCount(value: number) {
  return number.format(value);
}

export function isTokenId(id: number) {
  return Number.isInteger(id) && id >= TOKEN_MIN && id < TOKEN_MIN + TOKEN_COUNT;
}

export function tokenPosition(id: number) {
  const offset = id - TOKEN_MIN;
  return { row: Math.floor(offset / GRID), col: offset % GRID };
}

export function slugify(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function attributeCountLabel(count: number) {
  return count === 1 ? "1 attribute" : `${count} attributes`;
}

export function tokenLayers(data: CatalogueData, id: number): LayerData[] {
  return data.tokens.layers[id - TOKEN_MIN].map((index) => data.layers[index]);
}

/** Attribute ids in drawing order, as RendererV2 lists them (base and implicit mouth skipped). */
export function tokenAttributes(data: CatalogueData, id: number): number[] {
  return tokenLayers(data, id).flatMap((layer) => (layer.role === "attribute" ? [layer.attribute] : []));
}

export function tokenType(data: CatalogueData, id: number) {
  return data.types[data.tokens.type[id - TOKEN_MIN]];
}

export function tokenSkin(data: CatalogueData, id: number) {
  const base = tokenLayers(data, id)[0];
  return base.role === "base" ? data.skins[base.skin] : "";
}

// Zombie, Ape and Alien carry their own skin, so the human tones are the only
// skin options that say anything the type filter doesn't.
const HUMAN_SKINS = 4;

export function buildCatalogue(data: CatalogueData): Catalogue {
  const column = () => new Int16Array(TOKEN_COUNT).fill(-1);
  const type = column();
  const skin = column();
  const count = column();
  const categories = data.categories.map(column);
  const attributeTotals = new Array<number>(data.attributes.length).fill(0);

  data.tokens.layers.forEach((indices, t) => {
    type[t] = data.tokens.type[t];
    let attributes = 0;
    for (const index of indices) {
      const layer = data.layers[index];
      if (layer.role === "base") skin[t] = layer.skin;
      if (layer.role === "attribute") {
        attributes += 1;
        attributeTotals[layer.attribute] += 1;
        categories[data.attributes[layer.attribute].category][t] = layer.attribute;
      }
    }
    count[t] = attributes;
  });

  const totals = (valueOf: Int16Array, size: number) => {
    const out = new Array<number>(size).fill(0);
    for (const value of valueOf) if (value >= 0) out[value] += 1;
    return out;
  };

  const typeTotals = totals(type, data.types.length);
  const skinTotals = totals(skin, data.skins.length);
  const countTotals = totals(count, 9);
  const typeDimension: Dimension = {
    key: "type",
    label: "Type",
    valueOf: type,
    options: data.types.map((label, value) => ({ value, label, slug: slugify(label), total: typeTotals[value] })),
  };
  const skinDimension: Dimension = {
    key: "skin",
    label: "Skin tone",
    valueOf: skin,
    options: data.skins
      .slice(0, HUMAN_SKINS)
      .map((label, value) => ({ value, label, slug: slugify(label), total: skinTotals[value] })),
  };
  const countDimension: Dimension = {
    key: "attributes",
    label: "Attribute count",
    valueOf: count,
    options: countTotals.flatMap((total, value) =>
      total ? [{ value, label: attributeCountLabel(value), slug: String(value), total }] : [],
    ),
  };
  const categoryDimensions: Dimension[] = data.categories.map((label, category) => ({
    key: slugify(label),
    label,
    valueOf: categories[category],
    options: data.attributes
      .map((attribute, value) => ({ attribute, value }))
      .filter(({ attribute }) => attribute.category === category)
      .map(({ attribute, value }) => ({
        value,
        label: attribute.name,
        slug: attribute.slug,
        total: attributeTotals[value],
      }))
      .sort((a, b) => a.label.localeCompare(b.label, "en-US")),
  }));

  return {
    data,
    dimensions: [typeDimension, skinDimension, countDimension, ...categoryDimensions],
    typeDimension,
    countDimension,
    attributeTotals,
  };
}

export function summarizeDimensions(catalogue: Catalogue): DimensionSummary[] {
  return catalogue.dimensions.map(({ key, label, options }) => ({ key, label, options }));
}

export function hasSelection(selection: Selection) {
  return Object.values(selection).some((values) => values && values.length > 0);
}

export type Evaluation = {
  /** 1 where the punk matches every selected dimension. */
  matches: Uint8Array;
  count: number;
  /** Per dimension, per value: how many would match if that value were the dimension's only choice. */
  facets: Record<DimensionKey, Int32Array>;
};

/**
 * OR within a dimension, AND across dimensions. Facet counts ignore their own
 * dimension, so each option shows what selecting it would leave.
 */
export function evaluate(catalogue: Catalogue, selection: Selection): Evaluation {
  const active = catalogue.dimensions.flatMap((dimension) => {
    const values = selection[dimension.key];
    if (!values || values.length === 0) return [];
    const accept = new Uint8Array(valueRange(dimension));
    for (const value of values) accept[value] = 1;
    return [{ dimension, accept }];
  });

  const facets: Record<DimensionKey, Int32Array> = {};
  for (const dimension of catalogue.dimensions) facets[dimension.key] = new Int32Array(valueRange(dimension));

  const matches = new Uint8Array(TOKEN_COUNT);
  let count = 0;
  for (let t = 0; t < TOKEN_COUNT; t++) {
    let failures = 0;
    let failed: Dimension | null = null;
    for (const { dimension, accept } of active) {
      const value = dimension.valueOf[t];
      if (value < 0 || !accept[value]) {
        failures += 1;
        failed = dimension;
        if (failures > 1) break;
      }
    }
    if (failures === 0) {
      matches[t] = 1;
      count += 1;
      for (const dimension of catalogue.dimensions) {
        const value = dimension.valueOf[t];
        if (value >= 0) facets[dimension.key][value] += 1;
      }
    } else if (failures === 1 && failed) {
      const value = failed.valueOf[t];
      if (value >= 0) facets[failed.key][value] += 1;
    }
  }
  return { matches, count, facets };
}

function valueRange(dimension: Pick<Dimension, "options">) {
  return Math.max(0, ...dimension.options.map((option) => option.value)) + 1;
}

export function describeSelection(dimensions: DimensionSummary[], selection: Selection, count: number) {
  const groups = dimensions.flatMap((dimension) => {
    const values = selection[dimension.key];
    if (!values || values.length === 0) return [];
    const labels = dimension.options.filter((option) => values.includes(option.value)).map((option) => option.label);
    return [labels.join(" or ")];
  });
  if (groups.length === 0) return `All ${formatCount(TOKEN_COUNT)}, each at a fixed place.`;
  const total = formatCount(TOKEN_COUNT);
  const lead = count === 0 ? `None of the ${total}` : `${formatCount(count)} of ${total}`;
  return `${lead} match ${groups.join(" and ")}.`;
}

export function selectionFromParams(dimensions: DimensionSummary[], params: URLSearchParams): Selection {
  const selection: Selection = {};
  for (const dimension of dimensions) {
    const slugs = params.get(dimension.key)?.split(",") ?? [];
    const values = dimension.options.filter((option) => slugs.includes(option.slug)).map((option) => option.value);
    if (values.length) selection[dimension.key] = values;
  }
  return selection;
}

export function selectionToParams(dimensions: DimensionSummary[], selection: Selection) {
  const params = new URLSearchParams();
  for (const dimension of dimensions) {
    const values = selection[dimension.key];
    if (!values || values.length === 0) continue;
    const slugs = dimension.options.filter((option) => values.includes(option.value)).map((option) => option.slug);
    params.set(dimension.key, slugs.join(","));
  }
  return params;
}

/** A link to the map, pre-filtered, e.g. mapHref({ type: "male", hair: "tiara" }). */
export function mapHref(filters: Record<DimensionKey, string>) {
  const params = new URLSearchParams(filters);
  return `/collection?${params.toString().replace(/%2C/g, ",")}`;
}

/** n ids spread evenly through the wearers, so examples don't cluster at the start of the range. */
export function spreadExamples(catalogue: Catalogue, dimensionKey: DimensionKey, value: number, n = 8): number[] {
  const dimension = catalogue.dimensions.find((d) => d.key === dimensionKey);
  if (!dimension) return [];
  const ids: number[] = [];
  dimension.valueOf.forEach((v, t) => {
    if (v === value) ids.push(TOKEN_MIN + t);
  });
  if (ids.length <= n) return ids;
  return Array.from({ length: n }, (_, i) => ids[Math.floor((i * ids.length) / n)]);
}
