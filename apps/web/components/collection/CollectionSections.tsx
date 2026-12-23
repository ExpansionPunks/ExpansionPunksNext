import Link from "next/link";
import { Plate } from "@/components/ui/Plate";
import { staticPunkIds } from "@/lib/site-data";
import { AttributesBrowser, type AttributeGroupData } from "./AttributesBrowser";
import {
  TOKEN_MIN,
  formatCount,
  mapHref,
  slugify,
  spreadExamples,
  type Catalogue,
} from "./catalogue";

// The original collection's counts, for the one comparison each type sentence makes.
const CRYPTOPUNKS: Record<string, number> = { Female: 3840, Male: 6039, "Non-Binary": 0, Zombie: 88, Ape: 24, Alien: 9 };

const staticPunks: ReadonlySet<number> = new Set(staticPunkIds);

/** A punk to stand for a set: the lowest ID that has a static PNG, else the lowest ID. */
function representative(ids: number[]) {
  return ids.find((id) => staticPunks.has(id)) ?? ids[0];
}

function idsWhere(catalogue: Catalogue, key: string, value: number) {
  const dimension = catalogue.dimensions.find((d) => d.key === key)!;
  const ids: number[] = [];
  dimension.valueOf.forEach((v, t) => v === value && ids.push(TOKEN_MIN + t));
  return ids;
}

export function TypesList({ catalogue }: { catalogue: Catalogue }) {
  const { typeDimension } = catalogue;
  return (
    <ul className="cat-types">
      {typeDimension.options.map((option) => {
        const ids = idsWhere(catalogue, "type", option.value);
        const theirs = CRYPTOPUNKS[option.label];
        return (
          <li key={option.slug}>
            <Plate tokenId={representative(ids)} scale={6} />
            <div>
              <p className="cat-type-sentence">
                <span className="num">{formatCount(option.total)}</span> {option.label} xPunks.
              </p>
              <p className="secondary">
                {theirs ? `CryptoPunks has ${formatCount(theirs)}.` : "CryptoPunks has none."}
              </p>
              <p className="small">
                <Link href={mapHref({ type: option.slug })}>Show them on the map</Link>
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function AttributesTable({ catalogue }: { catalogue: Catalogue }) {
  const { data } = catalogue;
  const layerUse = new Array<number>(data.layers.length).fill(0);
  for (const indices of data.tokens.layers) for (const index of indices) layerUse[index] += 1;

  const countRows = catalogue.countDimension.options.map((option) => ({
    key: `count-${option.slug}`,
    name: option.label,
    href: mapHref({ attributes: option.slug }),
    total: option.total,
    examples: spreadExamples(catalogue, "attributes", option.value),
    thumb: null as string | null,
  }));

  const groups: AttributeGroupData[] = [
    { category: "Attribute count", rows: countRows },
    ...data.categories.map((category, index) => ({
      category,
      rows: data.attributes
        .map((attribute, value) => ({ attribute, value }))
        .filter(({ attribute }) => attribute.category === index)
        .map(({ attribute, value }) => ({
          key: `${slugify(category)}-${attribute.slug}`,
          name: attribute.name,
          href: mapHref({ [slugify(category)]: attribute.slug }),
          total: catalogue.attributeTotals[value],
          examples: spreadExamples(catalogue, slugify(category), value),
          thumb: data.layers[attribute.layers.reduce((best, layer) => (layerUse[layer] > layerUse[best] ? layer : best))].file,
        }))
        .sort((a, b) => a.total - b.total || a.name.localeCompare(b.name, "en-US")),
    })),
  ];

  return <AttributesBrowser groups={groups} />;
}
