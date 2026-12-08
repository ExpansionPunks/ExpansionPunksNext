import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CollectionStatus } from "@/components/collection/CollectionStatus";
import { ContractsLine } from "@/components/content/ContractsLine";
import styles from "@/components/content/content.module.css";
import { EvidenceLink } from "@/components/site/EvidenceLink";
import { LaunchLedger, LaunchSummary, MigrateLabel } from "@/components/site/LaunchStatus";
import { ButtonLink } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { evidenceLinks, evidencePublished, isEvidencePublished } from "@/lib/evidence-links";
import { rewardsEnabled } from "@/lib/rewards-contracts";
import { officialLinks } from "@/lib/site-data";
import "../migrate/migrate.css";

export const metadata: Metadata = {
  title: "How migration works",
  description:
    "How migrating an ExpansionPunk onchain works, live progress, and XIP 25 holder rewards.",
};

function External({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} rel="noreferrer" target="_blank">
      {children}
    </a>
  );
}

export default function MigrationPage() {
  return (
    <>
      <PageHeader
        title="How migration works"
        lead="Burn your legacy 2021 punk to mint the exact same ID on the new onchain contract, with the art stored directly on Ethereum."
      >
        <div className={styles.headerActions}>
          <ButtonLink href="/migrate" variant="primary">
            <MigrateLabel />
          </ButtonLink>
          <LaunchSummary />
        </div>
      </PageHeader>

      <div className={`${styles.migrationLayout} wrap`}>
        <div className={styles.migrationMain}>
          <Section id="status" title="Live status & timeline">
        <div className={styles.stack}>
          {rewardsEnabled ? (
            <Suspense fallback={<p className="secondary">Reading the contracts…</p>}>
              <CollectionStatus embedded />
            </Suspense>
          ) : null}
          <LaunchLedger />
        </div>
      </Section>

      <Section id="what-happens" title="The swap">
        <div className="prose">
          <ol>
            <li>
              Your legacy punk is sent to the burn address (<code>0x…dEaD</code>) permanently.
            </li>
            <li>The new contract mints the exact same token ID straight to your wallet.</li>
            <li>
              From then on, the contract renders the image and traits directly onchain, with no IPFS or external servers.
            </li>
          </ol>
          <p>
            You can migrate up to 25 punks in one transaction. Batches are atomic: if one punk can&apos;t
            move, the whole transaction reverts and nothing changes.
          </p>
        </div>
      </Section>

      <Section id="before-you-start" title="Good to know">
        <div className="prose">
          <p className={styles.firstNote}>
            Migration is permanent. The new token contract has no admin key, so nobody can reverse a
            migration or recover a mistake.
          </p>
          <p>
            You don&apos;t have to migrate right away, or ever. Your legacy punk keeps working, though
            its image still depends on IPFS. Migration stays open permanently even after rewards close.
          </p>
          <p>
            The first time you migrate, your wallet prompts twice: one approval and one migration
            transaction. After that, any future batches only need a single confirmation.
          </p>
          <p>
            Punks held inside a{" "}
            <EvidenceLink href={evidenceLinks.migration.limitations}>
              vault (such as NFTX), staking, or escrow contract
            </EvidenceLink>{" "}
            must be withdrawn to your wallet first.
          </p>
          <p>
            <strong>Smart-contract wallets.</strong> If you migrate from a smart-contract wallet
            that rejects ETH or uses more than 50k gas on receive, your migration still succeeds and
            the base reward is held for you to withdraw to any address inside the 12-month window.
          </p>
          <p>
            Use the app at <Link href="/migrate">/migrate</Link> on this site and nowhere else. Before
            signing, you can verify the contract address under <a href="#check">Verify &amp; links</a>.
          </p>
        </div>
      </Section>

      <Section id="rewards" title="Rewards">
        <div className="prose">
          <p>
            XIP 25 returns most of the DAO treasury to holders in ETH, framed in the vote as &quot;a
            community thank-you, not an investment return.&quot;
          </p>
          <ul>
            <li>
              <strong>Base reward (automatic).</strong>{" "}
              <span className="num">0.001607 ETH</span> per punk, paid automatically inside your
              migration transaction during the first 12 months. It goes to whoever migrates the punk.
            </li>
            <li>
              <strong>Participation reward (separate claim).</strong>{" "}
              <span className="num">12.0494 ETH</span> shared across{" "}
              <span className="num">3,016</span> eligible wallets based on holding history and DAO votes
              (snapshot block <span className="num">25,529,960</span>). Migrate at least one punk from
              that wallet to unlock it, then click <strong>Claim</strong> under{" "}
              <Link href="/migrate#rewards">Your rewards</Link> within the same 12 months.{" "}
              <EvidenceLink href={evidenceLinks.rewards.methodology}>How it was calculated</EvidenceLink>.
            </li>
            <li>
              <strong>DAO punks raffle.</strong> The DAO recovered <span className="num">46</span>{" "}
              legacy punks (40 from NFTX plus 6 held in the Safe) for the post-launch community raffle.
            </li>
          </ul>

          <table className={styles.slimTable}>
            <caption className="visually-hidden">Treasury allocation from the November 6, 2026 snapshot</caption>
            <thead>
              <tr>
                <th scope="col">Pool</th>
                <th scope="col" className={styles.numCol}>ETH</th>
                <th scope="col">Purpose</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Base rewards</td>
                <td className={styles.numCol}>16.0659</td>
                <td>40% of XIP 25 pool across 10,000 IDs</td>
              </tr>
              <tr>
                <td>Participation rewards</td>
                <td className={styles.numCol}>12.0494</td>
                <td>30% of XIP 25 pool across 3,016 wallets</td>
              </tr>
              <tr>
                <td>Community grants &amp; ops</td>
                <td className={styles.numCol}>12.0494</td>
                <td>12 ETH grants + 0.0494 ETH supporting costs</td>
              </tr>
              <tr>
                <td>XIP 24 dev milestones</td>
                <td className={styles.numCol}>10.0000</td>
                <td>Reserved from 50.1648 ETH Safe balance</td>
              </tr>
            </tbody>
          </table>

          <p className="secondary small">
            Snapshot pinned November 6, 2026 (block <span className="num">26,357,918</span>). Full
            accounting and post-year-1 wind-down rules:{" "}
            <EvidenceLink href={evidenceLinks.treasury.snapshot}>treasury snapshot</EvidenceLink> ·{" "}
            <EvidenceLink href={evidenceLinks.deployment.differences}>XIP implementation notes</EvidenceLink>.
          </p>
        </div>
      </Section>

      <Section id="changes" title="Differences from XIP 24 & 25">
        <div className="prose">
          <details className={styles.detailsBlock}>
            <summary>Summary of implementation details vs. XIP 24 &amp; 25</summary>
            <div className={styles.detailsBody}>
              <table className={styles.slimTable}>
                <thead>
                  <tr>
                    <th scope="col">Topic</th>
                    <th scope="col">XIP text</th>
                    <th scope="col">Shipped contract</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Base reward</td>
                    <td>Snapshot holders</td>
                    <td>Whoever migrates in year 1</td>
                  </tr>
                  <tr>
                    <td>Claim window</td>
                    <td>6 months</td>
                    <td>12 months (year 2 pro-rata latch)</td>
                  </tr>
                  <tr>
                    <td>Payout asset</td>
                    <td>ETH &amp; USDC (Discord draft)</td>
                    <td>ETH only</td>
                  </tr>
                  <tr>
                    <td>Grants / ops</td>
                    <td>25% / 5%</td>
                    <td>12 ETH fixed grants + remainder ops</td>
                  </tr>
                  <tr>
                    <td>Raffle supply</td>
                    <td>~30 punks</td>
                    <td>46 recovered legacy punks</td>
                  </tr>
                  <tr>
                    <td>Royalties</td>
                    <td>5% on legacy (XIP 5)</td>
                    <td>0% onchain (immutable, no admin key)</td>
                  </tr>
                  <tr>
                    <td>Review</td>
                    <td>Independent audit</td>
                    <td>
                      Internal &amp; outside reviews (Aug 2026) +{" "}
                      <EvidenceLink href={evidenceLinks.migration.forkSuite}>mainnet-fork suite</EvidenceLink>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="secondary small">
                <EvidenceLink href={evidenceLinks.deployment.differences}>
                  Full implementation register on GitHub
                </EvidenceLink>
                {isEvidencePublished(evidenceLinks.deployment.differences) ? "." : " publishes with the release."}
              </p>
            </div>
          </details>
        </div>
      </Section>

      <Section id="check" title="Verify & links">
        <div className="prose">
          <ul>
            <li>
              <External href={officialLinks.votes.xip24}>XIP 24 on Snapshot</External>: unanimous vote
              (266 for, 0 against) to put the art onchain.
            </li>
            <li>
              <External href={officialLinks.votes.xip25}>XIP 25 on Snapshot</External>: DAO wind-down
              and treasury distribution.
            </li>
            <li>
              <External href={officialLinks.github}>Source on GitHub</External> ·{" "}
              <External href={officialLinks.discord}>Discord</External>
            </li>
            <li>
              <EvidenceLink href={evidenceLinks.contracts.all}>Contract source</EvidenceLink> ·{" "}
              <EvidenceLink href={evidenceLinks.deployment.verifier}>Mainnet verifier script</EvidenceLink> ·{" "}
              <EvidenceLink href={evidenceLinks.artwork.tool}>10k artwork verification tool</EvidenceLink>
            </li>
            <li>
              <EvidenceLink href={evidenceLinks.treasury.snapshot}>Treasury snapshot</EvidenceLink> ·{" "}
              <EvidenceLink href={evidenceLinks.treasury.ledger}>Safe ledger</EvidenceLink> ·{" "}
              <EvidenceLink href={evidenceLinks.treasury.checklist}>Transaction checklist</EvidenceLink> ·{" "}
              <EvidenceLink href={evidenceLinks.rewards.merkle}>Participation Merkle tree</EvidenceLink>
            </li>
            <li>
              <ContractsLine />
            </li>
          </ul>
          {evidencePublished ? null : (
            <p className="secondary small">
              The contract source, verifier, treasury ledger and Merkle list publish on GitHub with the release.
            </p>
          )}
          <div className={styles.chapterFooterActions}>
            <ButtonLink href="/migrate" variant="primary">
              <MigrateLabel />
            </ButtonLink>
            <Link href="/collection">Browse the collection</Link>
          </div>
        </div>
      </Section>
        </div>

        <aside className={styles.migrationRail} aria-label="Migration overview">
          <nav className={styles.migrationToc} aria-label="On this page">
            <p className={styles.migrationTocTitle}>On this page</p>
            <ul className={styles.migrationTocList}>
              <li>
                <a href="#status">Live status &amp; timeline</a>
              </li>
              <li>
                <a href="#what-happens">The swap</a>
              </li>
              <li>
                <a href="#before-you-start">Good to know</a>
              </li>
              <li>
                <a href="#rewards">Rewards</a>
              </li>
              <li>
                <a href="#changes">Differences from XIP 24 &amp; 25</a>
              </li>
              <li>
                <a href="#check">Verify &amp; links</a>
              </li>
            </ul>
          </nav>

          <dl className={styles.migrationFacts}>
            <div>
              <dt>Collection</dt>
              <dd>10,000 punks</dd>
            </div>
            <div>
              <dt>Batch limit</dt>
              <dd>Up to 25 per tx</dd>
            </div>
            <div>
              <dt>Base reward</dt>
              <dd>0.001607 ETH / punk</dd>
            </div>
            <div>
              <dt>Reward window</dt>
              <dd>12 months</dd>
            </div>
            <div>
              <dt>Migration window</dt>
              <dd>Permanent</dd>
            </div>
          </dl>
        </aside>
      </div>
    </>
  );
}
