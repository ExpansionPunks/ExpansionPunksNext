import type { Metadata } from "next";
import { ProjectChapter } from "@/components/content/ProjectChapter";
import styles from "@/components/content/content.module.css";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { officialLinks } from "@/lib/site-data";

export const metadata: Metadata = {
  title: "Project",
  description:
    "Why ExpansionPunks was made in 2021 and why its art is moving onto Ethereum.",
};

const sources = {
  geekwire:
    "https://www.geekwire.com/2022/why-this-microsoft-employee-expanded-an-iconic-nft-collection-to-make-a-more-diverse-inclusive-set/",
  inclusivePunkverse: "https://medium.com/@Posvar/a-more-diverse-and-inclusive-punkverse-da2a27db8911",
  stepByStep: "https://medium.com/geekculture/expansionpunks-welcome-to-the-more-inclusive-punkverse-aa77e675bcf5",
};

const proposal = (id: string) => `${officialLinks.snapshot}/proposal/${id}`;
const votes = {
  xip1: proposal("0xf2292a8e76f5ec6069f9320693023e0591cfb95a6fb29856b2678d07c499ce32"),
  xip4: proposal("0xeb8a84401bee668ca96a4033b59303761faaf310e54e756d32447f9c481aae85"),
  xip5: proposal("0xccbc2a8a75dcdfbfcdf9737a2620b0046593f7354c11a8725e6d3288687c2fc3"),
  xip12: proposal("0x22854f89e3ceb1cd8eb591ea974b59f200be5ce07392b73f447a0901ac5f5371"),
  xip21: proposal("0x1a711465cc351be3e96ce32a803a94a45098f2e0d306f335d313dfc3195fbe08"),
  xip22: proposal("0x943e4b8741249caaa690b871b43dc454f9f4f08dfa4385b207bbb543765bbaa1"),
};

function Source({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} rel="noreferrer" target="_blank">
      {children}
    </a>
  );
}

export default function ProjectPage() {
  return (
    <>
      <PageHeader
        title="What is ExpansionPunks?"
        lead="10,000 punks launched in 2021 to fill the gaps in CryptoPunks — same 24×24 pixels and original traits, with more people in them."
      />

      <ProjectChapter
        id="why"
        title="How it started"
        plates={[
          { tokenId: 18873, caption: "#18873. Female, with a smile." },
          { tokenId: 13494, caption: "#13494. Female, with a cowboy hat." },
        ]}
      >
        <p>
          In 2021, one of the project&apos;s founders watched his three daughters look for a
          CryptoPunk. The oldest wanted a hoodie. The middle one wanted a smile. The youngest loved
          horses and wanted a cowboy hat. None of those exist on a female CryptoPunk.
        </p>
        <p>
          It turned out to be a pattern. Only 3,840 of the 10,000 CryptoPunks are female. 28 of the 87
          traits appear only on male punks, including the smile, the frown, the hoodie and every beard.
          All 121 aliens, apes and zombies have male faces. And no punk is anything other than male or
          female.
        </p>
        <p>
          &quot;Females can&apos;t show emotion. They can only wear lipstick,&quot; he{" "}
          <Source href={sources.geekwire}>told GeekWire</Source>. &quot;What kind of statement does that
          make for our daughters?&quot;
        </p>
      </ProjectChapter>

      <ProjectChapter
        id="what-changed"
        title="What changed"
        plates={[
          { tokenId: 10164, caption: "#10164. Male, with a tiara." },
          { tokenId: 10853, caption: "#10853. Non-Binary, with blonde hair and purple eye shadow." },
        ]}
      >
        <p>
          ExpansionPunks is the expansion pack. 10,000 new punks, #10000 to #19999, with the split
          flipped. 5,932 are female, 3,725 male and 214 Non-Binary, a type CryptoPunks never had. Put
          the two collections side by side and there are 9,772 female punks and 9,764 male ones.
        </p>
        <p>
          Traits stopped being sorted by gender. 442 punks with a female face smile or frown. 231 wear
          a hoodie and 115 a cowboy hat. Men wear tiaras, lipstick and pilot helmets. In all, 2,567
          xPunks, about one in four, wear something CryptoPunks only gave to the other gender. 85 of
          the 129 aliens, apes and zombies are female.
        </p>
      </ProjectChapter>

      <ProjectChapter
        id="how"
        title="How it was made"
        plates={[{ tokenId: 18124, caption: "#18124. One of 10 Alien xPunks, with a female face and a tiara." }]}
      >
        <p>
          &quot;ExpansionPunks are in no way intended as substitutes for original CryptoPunks,&quot;
          the team <Source href={sources.inclusivePunkverse}>wrote before launch</Source>. They were
          meant to sit next to them. The original creators{" "}
          <Source href={sources.stepByStep}>rebuilt the CryptoPunks traits</Source> as 200 layers in
          Photoshop, then checked the layers by regenerating all 10,000 CryptoPunks from them and
          matching every pixel. Every trait in ExpansionPunks is one of the original 87. The rare
          types stay rare: 10 aliens, 23 apes and 96 zombies, alongside 9, 24 and 88 in CryptoPunks.
        </p>
        <p>
          Checking trait combinations alone wasn&apos;t enough. In pixel art, layers overlap — a hat or
          hairstyle can hide another trait underneath — so two punks with different trait lists can
          still look identical. Other derivative collections missed that and ended up with visual
          clones of original CryptoPunks.
        </p>
        <p>
          To prevent that, every candidate was perceptually hashed against all 10,000 CryptoPunks
          (~100 million visual comparisons) and checked down to the pixel level against its closest
          CryptoPunk match, so every single ExpansionPunk is visually distinct before the original
          devs deployed the 2021 contract.
        </p>
      </ProjectChapter>

      <ProjectChapter id="who" title="The community & DAO">
        <p>
          The contract went live on August 15, 2021, and sat around 40% minted for months before
          selling out in roughly 90 minutes that December. 34% of the mint and all secondary
          royalties went to ExpansionDAO, a community treasury governed by holders on{" "}
          <Source href={officialLinks.snapshot}>Snapshot</Source>.
        </p>
        <p>
          Over four years and 27 proposals, holders actively steered the project together: structuring
          multi-year charitable giving (<Source href={votes.xip1}>XIP 1</Source>), funding a community
          buyback and NFTX pool (<Source href={votes.xip4}>XIP 4</Source>), raising royalties from 1%
          to 5% (<Source href={votes.xip5}>XIP 5</Source>), donating to OutRight Action International
          for LGBTIQ rights (<Source href={votes.xip12}>XIP 12</Source>), sponsoring an IRL gallery
          exhibition (<Source href={votes.xip21}>XIP 21</Source>), and acquiring CryptoPunk #2321 — a
          female punk — to hold as a community (<Source href={votes.xip22}>XIP 22</Source>).
        </p>
      </ProjectChapter>

      <ProjectChapter id="why-onchain" title="Why move onchain">
        <p>
          The tokens have always lived on Ethereum, but the artwork didn&apos;t. In 2021 the images
          were hosted on IPFS through Pinata, and in 2022 traffic outgrew the plan limit — causing
          punks to go dark at the end of each month. Even after patching the gateway, the legacy 2021
          contract remained tied to offchain URLs that can never be updated.
        </p>
        <p>
          Putting ExpansionPunks onchain solves that permanently. Instead of pointing at a server,
          the new contract stores all 200 compressed trait layers directly in Ethereum bytecode and
          composites each 24×24 SVG on demand. As long as Ethereum exists, every ExpansionPunk can be
          rendered pixel-for-pixel from the chain itself.
        </p>
        <p>
          Just as important, the new contract has no admin key, no upgrade path, and no royalties
          switch — relinquishing developer control so the collection belongs permanently to its
          holders. In May 2026, holders passed{" "}
          <Source href={officialLinks.votes.xip24}>XIP 24</Source> unanimously to make that move,
          alongside <Source href={officialLinks.votes.xip25}>XIP 25</Source> to wind down the DAO
          and return most of the treasury to the community.
        </p>
      </ProjectChapter>

      <Section>
        <div className={styles.actions}>
          <ButtonLink href="/migration" variant="primary">
            How migration works
          </ButtonLink>
          <ButtonLink href="/collection">Browse the collection</ButtonLink>
        </div>
      </Section>
    </>
  );
}
