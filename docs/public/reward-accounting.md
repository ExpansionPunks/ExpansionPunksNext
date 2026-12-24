# XIP 25 rewards and treasury accounting

This connects the final treasury tally to the immutable reward contract. The treasury amounts,
participation proofs, release inputs and deployment evidence are final. Grant and supporting-cost
custody destinations are set after funding.

## Latest treasury snapshot

At Ethereum block `26,357,918` on November 6, the fully consolidated Safe held
`50.164767062052652280 ETH`, with zero WETH and USDC. After reserving the two 5 ETH XIP 24
milestones, the final XIP 25 capacity is:

`40.164767062052652280 ETH`

Applying the proposal percentages while keeping grants at 12 ETH gives the current working estimate:

| Bucket | Final amount |
| --- | ---: |
| Base rewards | 16.065906824821060912 ETH |
| Participation rewards | 12.049430118615795684 ETH |
| Grants | 12.000000000000000000 ETH |
| Supporting-cost remainder | 0.049430118615795684 ETH |

The amounts reconcile exactly in wei. See [the final treasury snapshot](../treasury-snapshot-final.md).

### Finalization rule

The July values are an estimate, not a choice between two pre-existing pool sizes. Once the Safe transactions are prepared and the final executable ETH tally is known, calculate:

- base rewards = 40% of the final distributable tally;
- participation rewards = 30% of the final distributable tally;
- grants = fixed at 12 ETH;
- supporting costs = the remaining balance after those three buckets.

In formula form, for final distributable tally `T`:

`base = 0.40T`

`participation = 0.30T`

`grants = 12 ETH`

`supporting = T - base - participation - grants`

Supporting costs are the most flexible bucket and absorb the adjustment created by fixing grants at 12 ETH. The final calculation must be performed in wei with an explicit rounding policy.

The participation rubric and relative wallet weights stayed fixed. The allocations, proofs, Merkle root, reward manifest, website data and `release/mainnet-inputs.json` were regenerated for the final participation pool, below. The earlier 13.3717 ETH tree was a modeling candidate and is superseded.

## Historical June candidate model

The June 7 model values liquid treasury assets at `54.5722 ETH`. Reserving the two 5 ETH XIP 24 development milestones leaves `44.5722 ETH` for XIP 25.

Mainnet deployment gas is covered by the 10 ETH XIP 24 development payment and must not be deducted again.

| Bucket | Candidate amount |
| --- | ---: |
| Base rewards | 17.8289 ETH |
| Participation rewards | 13.3717 ETH |
| Grants | 12.0000 ETH |
| Supporting costs | 1.3716 ETH |
| **Total** | **44.5722 ETH** |

Actual conversion output and XIP 25 execution costs can change these amounts. A participation-pool change invalidates the allocations and Merkle root.

## Reward contract parameters

Final monetary values from the 2026-11-06 treasury snapshot and the published participation
cutoff (block 25,529,960). The Merkle tree is rebuilt against the final participation total:
all 3,016 proofs verify and the leaves sum exactly to the participation pool.

| Parameter | Value |
| --- | --- |
| Full reward/migration capacity | 10,000 |
| Base pool | 16,065,906,824,821,060,912 wei |
| Participation pool | 12,049,430,118,615,795,684 wei |
| Day-zero funding target | 28,115,336,943,436,856,596 wei |
| Base reward per punk | 1,606,590,682,482,106 wei |
| Base division remainder | 912 wei (stays in the contract and reaches the latch pot) |
| Participation recipients | 3,016 |
| Final-pool Merkle root | `0x725228d7ac8bd99618cdf86401dc7f7ced644391c158662dd49b586194c83f41` |
| Planned terminal sweep address | [0xfc722228615A5ab06cBd390D5862305d0C93D9f9](https://etherscan.io/address/0xfc722228615A5ab06cBd390D5862305d0C93D9f9) (2 of 4, verified) |

The initialization formula is:

`basePerPunk = (committed funding target - participation total) / 10,000`

### Why the divisor is 10,000 and not the number of punks that can migrate

The divisor is fixed at the full ID range. Two punks can never migrate: IDs 18680 and 19039 were
transferred to the dead address years ago, and nobody can act for that address. So at most 9,998
punks will ever collect a base reward against a divisor of 10,000.

That means the base reward is not the base pool divided by the punks that migrate. At least two
punks' worth of base reward is never paid out as base reward, and the figure grows by one
`basePerPunk` for every other punk whose owner does not migrate within the first 12 months.

None of it is lost. It stays in the contract, becomes part of the month-13 latch pot, and is
distributed pro rata to the wallets that did migrate in year one. Whatever is still unclaimed
after month 24 goes to the terminal sweep address published at deployment.

I chose a fixed 10,000 divisor over one matched to the reachable supply because it makes the
lifetime reward capacity impossible to exhaust. An earlier design capped it at 9,995, which left
a path where minting the reserved IDs late could have filled the cap and denied rewards to real
holders whose migration had already succeeded. Fixing the divisor at the full range closes that
path. The cost is the residue described above, which reaches migrators through the latch rather
than through the base payment.

### Timing and edge cases

- All windows run from the block in which the treasury Safe executes the funding call. That call
  has no deadline, so the public timeline is stated from its execution, not from its proposal.
- A base reward that can't be sent (a contract wallet that rejects ETH) is held for that wallet.
  It can be sent to another address until day 365. Participation claims also close at day 365.
  The latch opens in that same second, so a held reward that wasn't withdrawn becomes part of the
  latch pot.
- Only punks migrated in the first 365 days earn a latch share. A punk migrated later gets the
  onchain token but no reward.
- The latch pot is fixed by the first latch claim. ETH that reaches the contract after that goes
  to the sweep, not to the latch.
- The sweep address is immutable, but the Safe behind it can change its owners later. Its
  configuration is checked when the system is verified, not for the following two years.

## Participation methodology

- Cutoff: block `25,529,960`, July 14, 2026.
- 75% loyalty, 20% Snapshot governance, 5% long-holder/governance overlap.
- Square-root shaping, 30-day history floor, and 0.002 ETH minimum final payout.
- Discord excluded.
- XIP 25 excluded from governance scoring; all other proposals through cutoff retained.
- DAO Safe, formula-author wallet, Expansion Punks deployer wallet, legacy `fu()` wallet, and NFTX xPUNK custody vault excluded.

All 3,016 proofs verify and allocations sum exactly to `12.049430118615795684 ETH`. See
[reward evidence](../rewards/README.md).

## Required Safe transaction record

| Step | Safe transaction ID | Amount or output | Status |
| --- | --- | ---: | --- |
| WETH unwrap | `0xf9dda84b…27f1d` | 34.482207092106346848 WETH | Complete |
| USDC conversion | `0xfb9a0c32…76971` | 26,684.644243 USDC → 11.903233037230990880 WETH | Complete |
| CoW USDC allowance revocation | none | 0 ETH | Skipped (the Safe holds 0 USDC) |
| First development milestone | nonce 87, [`0x1288…550`](https://etherscan.io/tx/0x12882220fca1c37e98a0f71329db104ad7b5243a093d9a14eb1e517dbf322550) | 5 ETH | Complete |
| RewardsDistributor payable initialization | nonce 88, [`0xf1e7…3ee`](https://etherscan.io/tx/0xf1e7080426e0d96618b40938306069f6619283385caf85597fdb35a8d14a53ee) | 28.115336943436856596 ETH | Complete |
| Grant custody funding | TBD | TBD | Not prepared |
| Supporting-cost custody | TBD | TBD | Not prepared |
| Second development milestone | TBD | 5 ETH | Due after support |

## Final sign-off

- [x] Re-pull every meaningful Safe balance.
- [x] Record conversion output and pin the settled balance.
- [x] Reconcile every bucket to the wei with no rounding gap.
- [x] CoW USDC allowance: skipped, the Safe holds 0 USDC (CON-04 in the ledger).
- [x] Match participation allocation sum to the constructor (`node scripts/release/check-merkle.mjs`).
- [ ] Confirm the single payable Safe initialization transaction against your own `VerifyMainnet` run.
- [x] Verify the selected sweep Safe against the release policy and publish the address and owners.
- [ ] Have a second signer compare all values and addresses.
- [ ] Rebuild reward and release evidence after any input change.
