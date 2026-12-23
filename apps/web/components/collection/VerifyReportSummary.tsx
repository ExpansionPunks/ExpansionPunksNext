import { EvidenceLink } from "@/components/site/EvidenceLink";
import { formatDate } from "@/lib/display-format";
import { evidenceLinks, evidencePublished } from "@/lib/evidence-links";
import { verifyResult } from "@/lib/site-data";
import { formatCount } from "./catalogue";

/** The full-collection check, as sentences. Figures come from lib/site-data's verifyResult. */
export function VerifyReportSummary() {
  const r = verifyResult;
  return (
    <div className="cat-report prose">
      <p>
        Every punk was rebuilt from the renderer contract and compared with the original image the
        collection has always pointed to on IPFS. {formatCount(r.exact)} of the {formatCount(r.total)} match
        pixel for pixel. The other {formatCount(r.rounding)} differ only where the semi-transparent
        #DDDDDD80 colour is blended over the pixels beneath it (amber, skin, hair and other traits), by at
        most {r.maxObservedDelta} levels per channel (1 level on 3,910 punks, up to 4 on 5).{" "}
        {r.structural === 0 ? "None differ in shape." : `${formatCount(r.structural)} differ in shape.`}
      </p>
      <p>
        To check that they also look the same, we ran three separate perceptual hashes (aHash, dHash
        and pHash) on every original and its onchain rebuild. All {formatCount(r.total)} pairs read as
        the same image on all three: the largest gap on any punk is {r.maxPerceptualDist} of 64, and{" "}
        {r.perceptualThreshold} or fewer counts as the same image.
      </p>
      <p className="secondary small">
        Checked against the mainnet renderer on {formatDate(Date.parse(r.date) / 1000)}.{" "}
        <EvidenceLink href={evidenceLinks.artwork.report}>The report</EvidenceLink>,{" "}
        <EvidenceLink href={evidenceLinks.artwork.hashes}>the per-punk data</EvidenceLink> and{" "}
        <EvidenceLink href={evidenceLinks.artwork.tool}>the script that produced them</EvidenceLink>{" "}
        {evidencePublished ? "are on GitHub." : "go up on GitHub with the release."}
      </p>
    </div>
  );
}
