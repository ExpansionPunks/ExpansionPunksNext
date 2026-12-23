# XIP 25 pool re-derivation from the 2026-09-14 fork measurement

**Status: historical evidence, superseded by [`treasury-snapshot-final.md`](treasury-snapshot-final.md).**
When this was written no swap had executed. These figures come from quoting and executing the
consolidation against real Uniswap V3 liquidity on a mainnet fork pinned at block **25,968,000**
(`test/fork/SafeConsolidationFork.t.sol`). The authoritative snapshot was taken after the real
swaps settled.

They are recorded because they change a locked decision.

## Measured consolidation

At the fork block, executed through real `execTransaction` calls:

| Asset | Amount |
| --- | --- |
| ETH | 15.560062261019634885 |
| WETH | 22.578769054875355968 |
| USDC | 26,684.644243 |
| USDC → WETH quote | 10.772527920243513359 |
| **Consolidated total** | **48.911359236138504212 ETH** |

### The quote has moved a long way

| Source | USDC → WETH | Block |
| --- | --- | --- |
| `docs/treasury-snapshot-2026-07-17.md` (assumed) | 14.4692 | 25,553,863 |
| `docs/safe-phase-a-consolidation.md` (quoted) | 13.9318 | 25,697,352 |
| **This measurement** | **10.7725** | **25,968,000** |

That is **3.159 ETH below the August quote** and 3.697 ETH below July, on top of
the 0.5374 ETH gap the August document already flagged. Consolidated total is
**48.911 ETH against July's 52.608 core liquid**.

The direction of travel matters more than any single figure: every re-quote since
July has come in lower. Treat all derived pools as provisional until the swap
actually settles, and re-quote immediately before proposing each tranche.

## Re-derived pools

Using the locked formula from the 2026-08-06 decision: `T` is the distributable
tally after the two 5 ETH XIP 24 milestones; `base = floor(40% of T)`,
`participation = floor(30% of T)`, and `supporting` absorbs the remainder.

```text
consolidated tally   48.911359236138504212 ETH
less XIP 24          10 ETH
distributable T      38.911359236138504212 ETH

base          40%    15564543694455401684 wei
participation 30%    11673407770841551263 wei
```

### Branch A — 12 ETH grant target — is no longer feasible

```text
base + participation + 12 ETH  =  39237951465296952947 wei
distributable T                =  38911359236138504212 wei
supporting                     =  -326592229158448735 wei   (-0.3266 ETH)
```

A 12 ETH grant would be **30.83% of T** and would leave the supporting-cost
bucket **negative by 0.3266 ETH**. The locked decision defines
`supporting = T - base - participation - grants`, so Branch A no longer produces
a valid allocation. It is arithmetically excluded, not merely unattractive.

### Branch B — proposal percentages — is forced

```text
base          40%    15564543694455401684 wei   15.5645 ETH
participation 30%    11673407770841551263 wei   11.6734 ETH
grants        25%     9727839809034626053 wei    9.7278 ETH
supporting     5%     1945567961806925212 wei    1.9456 ETH  (5.00% exactly)
                     -----------------------
total                38911359236138504212 wei   reconciles to the wei
```

Derived deployment inputs:

```text
EXPECTED_FUND_WEI (base + participation)  27237951465296952947
basePerPunk  (floor(base / 10000))            1556454369445540
integer-division dust                                     1684 wei
```

## Consequences

1. **The 12 ETH grant target branch should be retired**, unless the real
   post-swap tally comes in materially above this measurement. The decision
   remains "resolved at the authoritative snapshot", but the branch it was
   hedging toward is currently unreachable.
2. **The Merkle tree must be regenerated.** Participation falls from
   13.3717 ETH to 11.6734 ETH — **12.70% lower**. Every one of the 3,200 leaf
   amounts changes, along with the root, proofs, manifests, and website data.
   This was already anticipated by the locked policy, which treats the current
   root as modeling evidence only.
3. **`basePerPunk` falls** from the 1,782,895,000,000,000 wei used in the fork
   rehearsal to 1,556,454,369,445,540 wei.
4. Grants at 9.7278 ETH is below the 12 ETH figure that has circulated. If that
   number has been communicated externally, it needs correcting before it hardens
   into an expectation.

## Treasury punk inventory — the sixth punk explained

The Safe holds **6** legacy punks, not the 5 reserves recorded in
`docs/mainnet-deployment-runbook.md`:

| Token | Origin |
| --- | --- |
| 10033, 13192, 14087, 17503, 19848 | The five reserve mints, tx `0x039d37a8…` |
| **18284** | Minted 2021-09-04 (block 13,155,738) by `0x324f6ead99aeda8b0083a4445e8df08a342e22e1`; transferred to the Safe at block 16,442,825 (2023-01-19), not via a marketplace |

Source: the legacy contract's Transfer events in `.context/data/rewards/raw/transfers.jsonl`. It is a donation to
the DAO predating the reserve mints — not an anomaly, just absent from the
runbook's inventory. The minter still holds 194 punks today.

Note for the XIP 25 raffle: the memory record of "~30 DAO xPunks" is not
reflected in this Safe, which holds 6. If those punks exist they are held
elsewhere, and the raffle plan needs its own inventory check.

Also relevant to base rewards: the 2026-08-06 decision notes that DAO-held legacy
punks must be transferred or raffled to final holders before migration if the
Safe is not intended to receive base or latch rewards. The fork run confirms the
Safe *does* receive its base reward directly when it migrates
(`test/fork/SafeMigrator.t.sol`), so this remains a live choice for all 6.

## Reproducing

```powershell
forge test --match-path 'test/fork/SafeConsolidationFork.t.sol' -vv
```
