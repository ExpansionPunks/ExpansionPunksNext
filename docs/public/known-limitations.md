# Known limitations and safety notes

xPunksOnchain favors immutability and public verification over administrative recovery.

## Immutable deployment

- Collection, renderer, descriptor, artwork pointers, and reward parameters cannot be upgraded.
- No owner can reverse migration, replace artwork, change the Merkle root, extend deadlines, or recover mistaken transfers.
- A wrong constructor value or data blob requires abandoning the deployment before public migration begins.

## Migration

- Migration permanently transfers the legacy token to the dead address.
- Batches are capped at 25 and revert atomically if one token is ineligible.
- Migration remains open indefinitely, but rewards do not.
- Buyers should verify that a legacy token is still unmigrated before purchase.

## Rewards

- Base and participation rewards close 12 months after initialization.
- Only first-year migrations count toward redistribution.
- Failed base payments become pending but must be redirected before month 12.
- Merkle eligibility cannot be amended after deployment.
- An eligible wallet must migrate at least one punk before claiming participation.
- Months 12-24 form a separate pro-rata claim period; residue then goes to the immutable terminal destination.
- The months 12-24 pot holds everything left at that point: unclaimed participation, forfeited pending credit and the base reward of punks that can never migrate. It is shared per punk migrated in year 1, so a holder who buys and migrates punks late in year 1 gets a larger share.
- The token gives the reward hook a fixed 250,000 gas. The worst case measured on today's gas schedule is about 132,000. If a future Ethereum upgrade raises storage costs enough to break that limit, migrations still succeed but pay no base reward and earn no latch weight; the site shows this from the `RewardsHookFailed` event.

## Wallets and infrastructure

- Wallets, RPCs, indexing, explorers, marketplaces, and hosting are external interfaces. Display failures do not change onchain ownership.
- The site disables claims if published Merkle data disagrees with the contract, but users should still verify addresses.
- Contract wallets that reject ETH may need to redirect payments.
- Sepolia costs do not predict mainnet gas prices.

## Artwork and metadata

- Art is rendered from onchain data, but marketplaces control their own refresh behavior.
- tokenURI reads can be heavy for RPC providers. The measured V2 worst case is below the release ceiling, but some public RPCs may impose lower limits.
- The 10,000-token report proves output at a pinned block and release commit, not identical rasterization by every viewer.

## No warranty

The contracts, website and scripts are open-source software under the MIT licence, provided as is and without warranty of any kind. A developer contracted by ExpansionDAO under XIP 24 built and deployed them. That engagement covered development, deployment and four weeks of best-effort support, not liability for losses from using the software. Migrating, claiming and every other transaction is the holder's own decision and at their own risk.

## Security posture

There has been no independent audit. The contracts went through internal security reviews ([2026-07-17](../security-review-2026-07-17.md) and later passes), a 41-of-41 mainnet-fork rehearsal of the full release including the attack checks, and a render check of all 10,000 punks against the original images. No exploit is known.

Report vulnerabilities privately as described in [SECURITY.md](../../SECURITY.md).
