import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  TOKEN_COUNT,
  TOKEN_MIN,
  attributeCountLabel,
  formatCount,
  isTokenId,
  mapHref,
  slugify,
  spreadExamples,
  tokenAttributes,
  tokenLayers,
  tokenSkin,
  tokenType,
} from "@/components/collection/catalogue";
import { getCatalogue } from "@/components/collection/catalogue-data";
import { LayerImage } from "@/components/collection/LayerImage";
import { Provenance } from "@/components/collection/Provenance";
import { PunkBackLink } from "@/components/collection/PunkBackLink";
import { PunkKeyboardNav } from "@/components/collection/PunkKeyboardNav";
import { PunkMigrationStatus } from "@/components/collection/PunkMigrationStatus";
import { PunkVerifier } from "@/components/collection/PunkVerifier";
import { PunkViews, type ViewLayer } from "@/components/collection/PunkViews";
import { SiblingSection } from "@/components/collection/SiblingView";
import { RandomPunkLink } from "@/components/collection/RandomPunkLink";
import { SpriteTile } from "@/components/collection/SpriteTile";
import { PunkShare } from "@/components/site/PunkShare";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { Plate } from "@/components/ui/Plate";
import { Section } from "@/components/ui/Section";
import { Tombstone } from "@/components/ui/Tombstone";
import { staticPunkIds } from "@/lib/site-data";
import { siteOrigin, socialMetadata } from "@/lib/social-meta";
import { MAINNET_LEGACY_ADDRESS } from "@/lib/stage";
import { verifyTarget } from "@/lib/verify-config";
import "@/components/collection/catalogue.css";

// The 100 punks with static PNGs are built ahead; every other record renders
// on first request and is then cached for good, since the art never changes.
export const dynamicParams = true;
export const revalidate = false;
export function generateStaticParams() {
  return staticPunkIds.map((id) => ({ id: String(id) }));
}

type PunkPageProps = { params: Promise<{ id: string }> };

async function tokenIdFrom(params: PunkPageProps["params"]) {
  const { id } = await params;
  const tokenId = /^\d{5}$/.test(id) ? Number(id) : NaN;
  return isTokenId(tokenId) ? tokenId : null;
}

function describe(id: number) {
  const { data } = getCatalogue();
  const type = tokenType(data, id);
  const skin = tokenSkin(data, id);
  return { type, skin, kind: type === skin ? type : `${type}, ${skin.toLowerCase()} skin` };
}

export async function generateMetadata({ params }: PunkPageProps): Promise<Metadata> {
  const tokenId = await tokenIdFrom(params);
  if (tokenId === null) return {};
  const { data } = getCatalogue();
  const names = tokenAttributes(data, tokenId).map((a) => data.attributes[a].name);
  const title = `ExpansionPunk #${tokenId}`;
  const details = `${describe(tokenId).kind}.${names.length ? ` ${names.join(", ")}.` : ""}`;
  return socialMetadata(
    tokenId,
    title,
    `${details} Explore the layers behind this 24 × 24 pixel punk.`,
    `${title} on amber. ${details} See every layer.`,
  );
}

export default async function PunkPage({ params }: PunkPageProps) {
  const tokenId = await tokenIdFrom(params);
  if (tokenId === null) notFound();

  const catalogue = getCatalogue();
  const { data, typeDimension, countDimension } = catalogue;
  const { type, kind } = describe(tokenId);
  const typeOption = typeDimension.options.find((o) => o.label === type)!;
  const attributeIds = tokenAttributes(data, tokenId);
  const countTotal = countDimension.options.find((o) => o.value === attributeIds.length)!.total;

  const layers = tokenLayers(data, tokenId);
  const viewLayers: ViewLayer[] = layers.map((layer) => ({
    file: layer.file,
    label:
      layer.role === "base"
        ? `Base, ${kind}`
        : layer.role === "implicit"
          ? "No mouth (drawn, not listed)"
          : `${data.categories[data.attributes[layer.attribute].category]}, ${data.attributes[layer.attribute].name}`,
  }));
  const attributeRows = layers.flatMap((layer) => {
    if (layer.role !== "attribute") return [];
    const attribute = data.attributes[layer.attribute];
    const category = data.categories[attribute.category];
    return [{ layer, attribute, category, total: catalogue.attributeTotals[layer.attribute] }];
  });

  const rarity = [
    `One of ${formatCount(typeOption.total)} ${type} xPunks.`,
    attributeIds.length === 0
      ? countTotal === 1
        ? "The only punk with no attributes."
        : `One of ${formatCount(countTotal)} with no attributes.`
      : countTotal === 1
        ? `The only punk with ${attributeCountLabel(attributeIds.length)}.`
        : `One of ${formatCount(countTotal)} with ${attributeCountLabel(attributeIds.length)}.`,
  ].join(" ");

  const previous = tokenId > TOKEN_MIN ? tokenId - 1 : TOKEN_MIN + TOKEN_COUNT - 1;
  const next = tokenId < TOKEN_MIN + TOKEN_COUNT - 1 ? tokenId + 1 : TOKEN_MIN;
  const sameType = spreadExamples(catalogue, "type", typeOption.value, 9).filter((id) => id !== tokenId).slice(0, 8);

  return (
    <>
      <PunkKeyboardNav previous={previous} next={next} />
      <div className="wrap cat-breadcrumb">
        <PunkBackLink />
      </div>
      <div className="punk-record wrap">
        <div className="cat-record-art">
          <PunkViews
            tokenId={tokenId}
            layers={viewLayers}
            image={
              <Plate
                tokenId={tokenId}
                scale={20}
                priority
                alt={`${kind}${attributeRows.length ? `, with ${attributeRows.map((row) => row.attribute.name).join(", ")}` : ""}`}
                caption={`ExpansionPunk #${tokenId}, 2021. 24 x 24 pixels.`}
              />
            }
          />
          <nav className="punk-record-nav cat-record-nav" aria-label="Other punks">
            <Link href={`/punk/${previous}`}>← #{previous}</Link>
            <Link href={`/punk/${next}`}>#{next} →</Link>
            <RandomPunkLink excludeId={tokenId} />
            <Link href={`/collection?punk=${tokenId}#map`}>On the map</Link>
          </nav>
          <PunkShare origin={siteOrigin} tokenId={tokenId} />
        </div>

        <div className="punk-record-label">
          <div className="cat-label-head">
            <h1>#{tokenId}</h1>
            <p className="cat-kind">{kind}</p>
            <p className="secondary">{rarity}</p>
          </div>

          {attributeRows.length ? (
            <ul className="cat-label-attributes" aria-label="Attributes">
              {attributeRows.map(({ layer, attribute, category, total }) => (
                <li key={layer.file}>
                  <LayerImage file={layer.file} k={2} />
                  <div>
                    <Link href={mapHref({ [slugify(category)]: attribute.slug })}>{attribute.name}</Link>
                    <p className="secondary small">
                      {category}, one of <span className="num">{formatCount(total)}</span>
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          <Tombstone
            rows={[
              { label: "Dimensions", value: "24 x 24 pixels" },
              {
                label: "Medium",
                value: `SVG drawn onchain from ${formatCount(layers.length)} of the contract's ${formatCount(data.layers.length)} stored layers`,
              },
              {
                label: "Token",
                value: (
                  <>
                    ID <span className="num">{tokenId}</span>. ERC-721 on Ethereum, legacy contract{" "}
                    <a className="mono" href={`https://etherscan.io/token/${MAINNET_LEGACY_ADDRESS}?a=${tokenId}`} rel="noreferrer" target="_blank">
                      {MAINNET_LEGACY_ADDRESS.slice(0, 6)}…{MAINNET_LEGACY_ADDRESS.slice(-4)}
                    </a>
                  </>
                ),
              },
              { label: "Generated", value: "2021" },
              {
                label: "Onchain",
                value: <PunkMigrationStatus tokenId={tokenId} />,
              },
            ]}
          />
        </div>
      </div>

      <Section id="provenance" title="Provenance">
        <Provenance tokenId={tokenId} />
      </Section>

      <Section
        id="siblings"
        title="Sibling"
        lead="The CryptoPunk this ExpansionPunk is closest to, pixel for pixel. Pink marks every pixel where the two differ."
      >
        <SiblingSection tokenId={tokenId} />
      </Section>

      {verifyTarget ? (
        <CollapsibleSection
          key={tokenId}
          id="verification"
          title="Verification"
          lead={`Read from the renderer contract${verifyTarget.chain.id === 1 ? " on Ethereum" : ""} and compared with the original IPFS image, in your browser.`}
        >
          <PunkVerifier tokenId={tokenId} />
        </CollapsibleSection>
      ) : null}

      <Section id="same-type" title={`Other ${type} xPunks`}>
        <div className="cat-strip">
          {sameType.map((id) => (
            <SpriteTile key={id} tokenId={id} k={3} href={`/punk/${id}`} />
          ))}
        </div>
        <p className="small">
          <Link href={mapHref({ type: typeOption.slug })}>All {formatCount(typeOption.total)} on the map</Link>
        </p>
      </Section>
    </>
  );
}
