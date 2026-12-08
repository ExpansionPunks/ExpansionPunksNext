// Canonical evidence on the public repo.
//
// The split this encodes: the site is the digest, the repo is the knowledge
// base. Anything the site asserts about the collection, the contracts, the
// rewards, or the deployment should be checkable, and the check lives in the
// repo rather than in prose here.
//
// Every path is declared in one place so a repo reorganisation is a single edit
// rather than a hunt through components, and so it is obvious at a glance which
// claims are backed and which are not yet.

const REPO = "https://github.com/ExpansionPunks/ExpansionPunksNext";

/**
 * Whether the evidence has actually been pushed to the public repo.
 *
 * Until it has, these paths resolve to a 404, and a dead link under a claim is
 * worse than no link: it reads as evidence while proving nothing. Components
 * use `EvidenceLink`, which renders plain text while this is false, so the copy
 * never has to change when publication happens.
 *
 * Set NEXT_PUBLIC_EVIDENCE_PUBLISHED=true once the repo is live.
 */
export const evidencePublished = process.env.NEXT_PUBLIC_EVIDENCE_PUBLISHED === "true";

// The release tag the links point at, so each claim keeps pointing at the bytes
// that backed it instead of a moving branch. Set per deploy context in
// netlify.toml; a new tag is a config change, not a code change.
const REF = process.env.NEXT_PUBLIC_EVIDENCE_REF || "main";

const blob = (path: string) => `${REPO}/blob/${REF}/${path}`;
const tree = (path: string) => `${REPO}/tree/${REF}/${path}`;

/**
 * Paths the public repo does not carry yet, even once it is live: the
 * deployment record exists only after mainnet, and the XIP differences
 * register waits for its holder-facing rewrite. Links to them stay plain text.
 * Remove a path here in the same change that publishes it.
 */
const NOT_YET_PUBLISHED = new Set([
  blob("docs/mainnet-deployment-record.md"),
  blob("docs/xip-implementation-differences.md"),
]);

/** Whether this evidence link resolves today. */
export function isEvidencePublished(href: string) {
  return evidencePublished && !NOT_YET_PUBLISHED.has(href);
}

export const evidenceLinks = {
  repo: REPO,

  // Contracts as deployed, and the sources a third party compiles to check them.
  contracts: {
    all: tree("src"),
    token: blob("src/ExpansionPunksOnchainV2.sol"),
    renderer: blob("src/RendererV2.sol"),
    descriptor: blob("src/PackedDescriptorV2.sol"),
    rewards: blob("src/RewardsDistributor.sol"),
  },

  // How the deployment is authorised and what it must satisfy. Paths follow
  // docs/public-repo-plan.md. The differences register is gated in the publish
  // manifest until the owner's holder-facing rewrite exists.
  deployment: {
    runbook: blob("docs/mainnet-deployment-runbook.md"),
    record: blob("docs/mainnet-deployment-record.md"),
    inputs: blob("release/mainnet-inputs.json"),
    differences: blob("docs/xip-implementation-differences.md"),
    verifier: blob("script/VerifyMainnet.s.sol"),
  },

  // Artwork reproduction: 10,000 tokens rendered onchain against the originals.
  artwork: {
    report: blob("verify/report/REPORT.md"),
    hashes: blob("verify/report/hashes.csv"),
    tool: tree("verify"),
    source: tree("layers"),
    check: blob("scripts/public/check_layer_fixtures.py"),
  },

  // Reward methodology and the tree every claim is proved against.
  rewards: {
    methodology: blob("docs/rewards/README.md"),
    merkle: blob(".context/data/rewards/output/merkle.json"),
    allocations: blob(".context/data/rewards/output/allocations.json"),
    pipeline: tree("scripts/rewards"),
  },

  // What the migration does under real mainnet conditions, and what it cannot do.
  migration: {
    hardening: blob("docs/fork-hardening-findings-2026-09-14.md"),
    forkSuite: tree("test/fork"),
    limitations: `${blob("docs/fork-hardening-findings-2026-09-14.md")}#5-stranded-punks`,
  },

  // The treasury plan before execution, and the ledger of what was executed.
  treasury: {
    snapshot: blob("docs/treasury-snapshot-final.md"),
    checklist: blob("docs/public/transaction-checklist.md"),
    ledger: blob("docs/public/treasury-ledger.md"),
  },
} as const;
