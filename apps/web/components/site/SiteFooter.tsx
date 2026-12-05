import { evidenceLinks, isEvidencePublished } from "@/lib/evidence-links";
import { officialLinks } from "@/lib/site-data";
import { MAINNET_LEGACY_ADDRESS, stageConfig } from "@/lib/stage";

// The deployment record exists only once mainnet is live and the repo is public.
const showContracts = stageConfig.stage === "mainnet" && stageConfig.migrationEnabled && isEvidencePublished(evidenceLinks.deployment.record);

const links = [
  { href: officialLinks.snapshot, label: "Snapshot votes" },
  { href: officialLinks.github, label: "Source on GitHub" },
  { href: officialLinks.discord, label: "Discord" },
  ...(showContracts ? [{ href: evidenceLinks.deployment.record, label: "Contracts" }] : []),
  { href: `https://etherscan.io/address/${MAINNET_LEGACY_ADDRESS}`, label: "Legacy contract on Etherscan" },
];

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner wrap">
        <div className="site-footer-statement">
          <p className="site-footer-name">ExpansionPunks. 10,000 punks, #10000 to #19999, since 2021.</p>
          <p>Not affiliated with CryptoPunks or Larva Labs.</p>
          <p>
            This site never asks for your seed phrase, and never asks you to send a punk or ETH to an
            address.
          </p>
        </div>
        <ul className="site-footer-links">
          {links.map(({ href, label }) => (
            <li key={label}>
              <a href={href} rel="noreferrer" target="_blank">
                {label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  );
}
