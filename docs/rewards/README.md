# Participation reward release artifacts

This directory is the public, reproducible paper trail for the XIP 25 participation distribution.

## Final distribution

- Cutoff block: `25,529,960`
- Snapshot timestamp: `2026-07-14T09:23:11Z`
- Pool: `12.049430118615795684 ETH` (30% of the distributable tally in [`treasury-snapshot-final.md`](../treasury-snapshot-final.md))
- Model: Balanced participation
- Component budgets: 75% loyalty, 20% governance, 5% long-holder/governance overlap
- Transform: square root within each component
- Minimum final payout: `0.002 ETH`
- Recipients: `3,016`
- Merkle root: `0x725228d7ac8bd99618cdf86401dc7f7ced644391c158662dd49b586194c83f41`

These figures match `.context/data/rewards/manifest.json` and the `merkleRoot` and `participationTotalWei` in `release/mainnet-inputs.json`, which the deploy script reads. An earlier candidate tree (13.3717 ETH, 3,200 recipients, root `0xe0ae…512`) was a model built before the treasury swaps and is superseded.

## Inputs

- [`participation-rubric-v1.json`](participation-rubric-v1.json) is the machine-readable scoring policy.
- [`exclusions-v1.json`](exclusions-v1.json) records the DAO treasury, formula-author,
  project-wallet, and non-beneficial protocol-custody exclusions.
- Raw transfers and Snapshot votes are stored under `.context/data/rewards/`.
- XIP 25 itself is retained in the raw Snapshot archive but excluded from governance scoring. Discord activity is not scored.

A recipient may have sold every punk after participating. The contract requires the recipient to migrate at least one xPunk before claiming; a recipient can acquire one on the open market.

## Reproduce

```powershell
python scripts/rewards/finalize_balanced.py
node scripts/rewards/build-merkle.mjs
python scripts/rewards/write_manifest.py
forge test --match-contract ParticipationMerkleTest
```

The finalizer fails when the cutoff block, pool, rubric, or exclusions disagree. The Merkle builder asserts unique nonzero leaves, exact pool sum, and verifies every proof before writing output.

Generated release files:

- `.context/data/rewards/output/scores.json`
- `.context/data/rewards/output/allocations.json`
- `.context/data/rewards/output/claims.csv`
- `.context/data/rewards/output/merkle.json`
- `.context/data/rewards/manifest.json`

Merkle leaves are domain-bound by hashing `chainId`, wallet, and amount. The generated `merkle.json` also stores `chainId` as a numeric field, and deployment rejects any artifact whose value differs from the target chain.
