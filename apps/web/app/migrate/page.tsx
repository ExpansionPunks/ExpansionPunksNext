import Link from "next/link";
import { Suspense } from "react";
import { MigrationFlow } from "@/components/migrate/MigrationFlow";
import { RewardsArea } from "@/components/migrate/RewardsArea";
import { StageGate } from "@/components/site/StageGate";
import { resolveLaunchStatus } from "@/lib/launch-status";
import { officialLinks } from "@/lib/site-data";
import { siteOrigin, socialMetadata } from "@/lib/social-meta";
import { stageConfig } from "@/lib/stage";
import "./migrate.css";

export const metadata = socialMetadata(
  "migrate",
  "Migrate your punks",
  "Check whether migration is open and what to expect before moving your ExpansionPunks onchain.",
  "Ready to migrate? A check mark picks out one ExpansionPunk from three portraits. Check migration status.",
);

export default function MigratePage() {
  const { gate } = resolveLaunchStatus(stageConfig);

  return (
    <>
      <div className="wrap migrate-page">
        <header className="migrate-header">
          <h1>Migrate your punks</h1>
          <Link href="/migration" className="small secondary">
            How it works
          </Link>
        </header>
        {gate ? (
          <StageGate title={gate.title}>{gate.body}</StageGate>
        ) : (
          <Suspense fallback={<p className="secondary">Loading…</p>}>
            <MigrationFlow shareOrigin={siteOrigin} />
          </Suspense>
        )}

        {/* The reward checker ships with the migration, not before it: until the
            app is live there is nothing to claim and the checker is still in testing. */}
        {gate ? null : (
          <section className="migrate-rewards" id="rewards" aria-labelledby="rewards-title">
            <h2 id="rewards-title">Your rewards</h2>
            <Suspense fallback={<p className="secondary">Loading…</p>}>
              <RewardsArea offerConnect={false} />
            </Suspense>
          </section>
        )}

        <nav className="migrate-more" aria-label="More">
          <Link href="/migration#status">Live status &amp; clock</Link>
          <Link href="/collection">The collection</Link>
          <a href={officialLinks.discord} rel="noreferrer" target="_blank">
            Questions on Discord
          </a>
        </nav>
      </div>
    </>
  );
}
