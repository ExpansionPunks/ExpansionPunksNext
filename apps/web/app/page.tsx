import Link from "next/link";
import { HeroPlate, type HeroPunk } from "@/components/site/HeroPlate";
import { LaunchHeadline, MigrateLabel } from "@/components/site/LaunchStatus";
import styles from "@/components/content/content.module.css";
import { socialMetadata } from "@/lib/social-meta";

export const metadata = socialMetadata(
  "home",
  "xPunksOnchain",
  "Explore 10,000 ExpansionPunks from 2021 and see how their 24 × 24 pixel art is moving onto Ethereum.",
  "xPunksOnchain. Punk art goes onchain. An alien punk in a tiara on amber. Explore the collection.",
);

const HERO_PUNKS: readonly HeroPunk[] = [
  {
    tokenId: 12238,
    caption: "ExpansionPunk #12238. Non-Binary, with straight dark hair and a chinstrap.",
  },
  {
    tokenId: 18124,
    caption: "ExpansionPunk #18124. One of 10 Alien xPunks, with a female face and a tiara.",
  },
  {
    tokenId: 18873,
    caption: "ExpansionPunk #18873. Female, with a smile.",
  },
  {
    tokenId: 10164,
    caption: "ExpansionPunk #10164. Male, with a tiara.",
  },
  {
    tokenId: 13494,
    caption: "ExpansionPunk #13494. Female, with a cowboy hat.",
  },
  {
    tokenId: 10853,
    caption: "ExpansionPunk #10853. Non-Binary, with blonde hair and purple eye shadow.",
  },
];

export default function HomePage() {
  return (
    <div className="home wrap">
      <header className="home-masthead">
        <h1>xPunksOnchain</h1>
        <div className="home-masthead-bar">
          <p className="home-masthead-copy">
            ExpansionPunks launched 10,000 punks in 2021 to bring more people into the Punkverse. Now
            it continues as a community project. Holders voted to move the art directly onto Ethereum
            so it lives forever (XIP 24), and to sunset the DAO (XIP 25).
          </p>
        </div>
      </header>
      <div className="home-stage">
        <HeroPlate punks={HERO_PUNKS} />
        <div className="home-statement">
          <div className={styles.stack}>
            <ul className="home-doors">
              <li>
                <Link href="/migrate">
                  <span className="home-door-title">
                    <MigrateLabel />
                    <span className="home-door-arrow" aria-hidden="true">→</span>
                  </span>
                </Link>
              </li>
              <li>
                <Link href="/collection">
                  <span className="home-door-title">
                    Browse the collection
                    <span className="home-door-arrow" aria-hidden="true">→</span>
                  </span>
                </Link>
              </li>
              <li>
                <Link href="/project">
                  <span className="home-door-title">
                    What is ExpansionPunks?
                    <span className="home-door-arrow" aria-hidden="true">→</span>
                  </span>
                </Link>
              </li>
            </ul>
          </div>
          <div className="home-quiet">
            <LaunchHeadline />
            <Link href="/migration">See how it works</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
