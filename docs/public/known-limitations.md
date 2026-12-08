# Known limitations and safety notes

ExpansionPunks Next favors immutability and public verification over administrative recovery.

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

## Wallets and infrastructure

- Wallets, RPCs, indexing, explorers, marketplaces, and hosting are external interfaces. Display failures do not change onchain ownership.
- The site disables claims if published Merkle data disagrees with the contract, but users should still verify addresses.
- Contract wallets that reject ETH may need to redirect payments.
- Sepolia costs do not predict mainnet gas prices.

## Artwork and metadata

- Art is rendered from onchain data, but marketplaces control their own refresh behavior.
- tokenURI reads can be heavy for RPC providers. The measured V2 worst case is below the release ceiling, but some public RPCs may impose lower limits.
- The 10,000-token report proves output at a pinned block and release commit, not identical rasterization by every viewer.

## Security posture

The candidate has extensive automated, exhaustive, adversarial, and internal review evidence, with no known unresolved exploit. This is not an independent audit. The release must state whether signers obtained external review or accepted internal-review-only risk.

Report vulnerabilities privately as described in [SECURITY.md](../../SECURITY.md).
