import Link from "next/link";
import { HeroPlate, type HeroPunk } from "@/components/site/HeroPlate";
import { LaunchSummary, MigrateLabel } from "@/components/site/LaunchStatus";
import styles from "@/components/content/content.module.css";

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
        <h1>ExpansionPunks</h1>
        <div className="home-masthead-bar">
          <p className="home-masthead-copy">
            10,000 pixel punks from 2021. The artwork is moving permanently onto Ethereum, with no
            IPFS or servers.
          </p>
          <LaunchSummary />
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
            </ul>
          </div>
          <div className="home-quiet">
            <Link href="/project">What is ExpansionPunks?</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
