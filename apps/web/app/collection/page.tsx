import Link from "next/link";
import { getCatalogue } from "@/components/collection/catalogue-data";
import { formatCount, summarizeDimensions } from "@/components/collection/catalogue";
import { CollectionExplorer } from "@/components/collection/CollectionExplorer";
import { AttributesTable, TypesList } from "@/components/collection/CollectionSections";
import { CollectionTabs } from "@/components/collection/CollectionTabs";
import { VerifyReportSummary } from "@/components/collection/VerifyReportSummary";
import { VerifySearch } from "@/components/collection/VerifySearch";
import { EvidenceLink } from "@/components/site/EvidenceLink";
import { evidenceLinks } from "@/lib/evidence-links";
import { socialMetadata } from "@/lib/social-meta";
import "@/components/collection/catalogue.css";

export const metadata = socialMetadata(
  "collection",
  "Collection",
  "Browse all 10,000 ExpansionPunks. Filter by type or attribute, then open a punk to inspect its layers.",
  "Find your punk. A grid of nine portraits highlights a punk in a cowboy hat. Browse all 10,000 ExpansionPunks.",
);

export default function CollectionPage() {
  const catalogue = getCatalogue();
  const { data } = catalogue;

  return (
    <CollectionTabs
      map={
        <section className="cat-map-section" id="map" aria-label="Map of the collection">
          <CollectionExplorer dimensions={summarizeDimensions(catalogue)} />
        </section>
      }
      traits={
        <div className="cat-traits-panel" id="traits">
          <section className="cat-subblock" id="types" aria-labelledby="types-heading">
            <h2 id="types-heading">Types</h2>
            <TypesList catalogue={catalogue} />
          </section>

          <section className="cat-subblock" id="attributes" aria-labelledby="attributes-heading">
            <h2 id="attributes-heading">Attributes</h2>
            <p className="secondary">
              {formatCount(data.attributes.length)} attributes across {data.categories.length} categories, rarest first.
              Click any attribute to filter the map.
            </p>
            <AttributesTable catalogue={catalogue} />
          </section>
        </div>
      }
      verify={
        <section className="cat-subblock" id="verify" aria-labelledby="verify-heading">
          <h2 id="verify-heading">How the art is stored &amp; verified</h2>
          <div className="cat-made">
            <p className="prose">
              The contract stores{" "}
              <EvidenceLink href={evidenceLinks.artwork.source}>
                {formatCount(data.layers.length)} trait layers
              </EvidenceLink>{" "}
              instead of 10,000 finished images. For each punk it reads the layers it wears and stacks them
              over the amber ground (checked by{" "}
              <EvidenceLink href={evidenceLinks.artwork.check}>the layer fixture script</EvidenceLink>). Open any{" "}
              <Link href="/punk/12238">punk page</Link> to inspect its layers in drawing order.
            </p>
            <VerifyReportSummary />
            <VerifySearch />
            <p className="small">
              <Link href="/migration#status">Live migration progress and reward clock →</Link>
            </p>
          </div>
        </section>
      }
    />
  );
}
