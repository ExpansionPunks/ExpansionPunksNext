# Contract reading pack

This is a guided review of the four contracts that go to mainnet. It exists so your final
read-through spends its attention where the money and the irreversibility are, rather than
spread evenly across 1,057 lines.

## How to use this

Read in the order below. Each contract gets four things: what it is responsible for, the
invariants it must hold, the specific line ranges worth slowing down on, and every finding any
review has raised, placed at the line it concerns.

The findings are there so you can check the reasoning against the source. Disagreeing with one
is the point of the exercise — three of the four reviews behind this document made at least one
claim that turned out to be wrong, including mine. If a finding does not survive your reading,
that is a result worth recording.

Two things to hold in mind throughout:

- **Everything here is immutable.** There is no proxy, no owner, no pause, and no upgrade path.
  A mistake in these files is permanent.
- **`src/` holds exactly these four files.** The V1 DEFLATE art stack and the separate
  `ExpansionPunksOnchain` base contract were deleted on 2026-10-25. `RendererV2` reads direct RLE
  through solady `SSTORE2` and never inflates anything.

Line numbers below match `src/` as of 2026-10-25. Any source edit moves them.

Reading order: **money → the data it guards → the code that reads it → the entry point**.

Sources folded in: `docs/security-review-2026-07-17.md`, the June 2026 V1 audit, the
2026-08-06 V2 directional audit (V2-01..V2-07) and its remediation review (R-01..R-04), and the
2026-10-25 first-principles review of the contracts (F-1..F-3). Those review notes are internal
and not in this repository; the findings they raised are folded into this pack.

---

## 1. `src/RewardsDistributor.sol`, 276 lines

Read this first. It is the only contract that holds ETH, and the only one with a privileged
caller.

### What it is responsible for

Holding the XIP 25 base and participation pools and paying them out under one 12/24-month clock.
It pays base rewards in-transaction as punks migrate, gated Merkle claims for participation, a
pro-rata latch share to year-one migrators, and a terminal sweep of whatever is left.

### Invariants it must hold

1. Total ETH paid out never exceeds `fundingTarget`, the exact amount the Safe supplies.
2. Base rewards never consume ETH reserved for participation claims.
3. `basePerPunk` cannot be influenced by anyone other than the Safe's approved funding.
4. Only the committed token contract can cause a base reward payment.
5. `initialize` runs at most once, and only from the immutable `initializer`.
6. A failed initialization leaves the Safe's ETH with the Safe.
7. A participation proof valid for one wallet cannot be claimed by another.
8. The latch pot, once snapshotted, cannot be over-distributed across all claimants.

### Read closely

| Lines | Why |
| --- | --- |
| 27 | `MAX_SUPPLY = 10_000`. This is both the lifetime notification cap and the `basePerPunk` divisor. It changed from 9,995 and it moves every downstream funding figure. |
| 32–44 | The seven immutables. Every one is permanent. Confirm each matches the value you signed off. |
| 100–125 | Constructor. Note the chain check at construction (112), the legacy-contract code check (113), and `_fundingTarget - _participationTotal >= MAX_SUPPLY` (117), which guarantees at least one wei of base per punk. |
| 129–152 | `initialize`. **The highest-risk code in the release.** Read every branch. |
| 156–159 | `receive()`. Reverts before initialization, which is what stops the EOA prefunding path. |
| 166–191 | `onMigrate`. The only path that pays base rewards. Check the caller guard and the cap. |
| 197–208 | `withdrawPending`. The only way out for a base reward whose push failed. Closes at day 365. |
| 215–234 | `claimParticipation`. Leaf construction, the `to` override, and the cap at `participationTotal`. |
| 240–260 | `claimLatch`. The pot snapshot and `Math.mulDiv` share calculation. |
| 264+ | `sweep`. One-shot, permissionless, fixed destination. |

### Findings inline

**Line 27, `MAX_SUPPLY = 10_000`.** V2-02 (medium, closed). The old value of 9,995 was below the
reachable population, which let a legacy admin fill the cap and permanently deny rewards to real
holders. Aligning it to the full ID range makes the cap unreachable: at most 9,998 punks can ever
migrate, because IDs 18680 and 19039 sit permanently at the dead address.

Worth checking as you read: the divisor is 10,000 but at most 9,998 punks can claim base, so at
least two punks' worth is never paid as base reward. It stays in the contract, becomes part of
the latch pot, and reaches year-one migrators pro-rata; anything still unclaimed goes to the
terminal sweep after month 24. This is disclosed in `docs/public/reward-accounting.md`.

**Lines 129–152, `initialize`.** V2-01 (high, closed). This is the finding that mattered most.
The audited version let a single deployment EOA bind `token` to an attacker address on an
already-funded contract and drain the base pool. The current version:

- restricts to the immutable `initializer` (line 130), which is the treasury Safe;
- is `payable` and requires `msg.value == fundingTarget` exactly (line 134), so the EOA never
  prefunds anything;
- pins the token's runtime codehash, passed in as `_tokenCodehash` (lines 135–137);
- checks with plain calls that the token points back at this distributor, commits to this
  distributor's codehash, and references the expected legacy contract (lines 139–143). A
  mismatch reverts `InvalidTokenCommitment`. A token whose getter reverts makes `initialize`
  revert with that token's own error data.

When you read this, the thing to satisfy yourself about is that the commitment is genuinely
bidirectional and not circular. The distributor deploys first knowing nothing about the token.
The token commits to `rewards.codehash` at its own construction. `initialize` then checks the
token against a codehash that was fixed before the token existed.

The codehash binds runtime code, not storage. F-1 showed that a clone of the genuine token with
seeded storage passes every check here. The contract-side fix was to delete `retryRewards`, the
only path that read seeded storage (section 4). The deploy-side defence is that signers compare
the Safe transaction hash with their own `script/VerifyMainnet.s.sol` output, which recomputes
the token's CREATE2 address.

**Line 149, `basePerPunk` derives from `fundingTarget`.** This is the subtle half of the V2-01
fix, and easy to skim past. The audited version used `address(this).balance`, which meant forced
ETH or a donation could move the approved economics. Using the immutable removes that entirely.
Excess ETH still lands in the contract but only enriches the latch pot and sweep.

**Line 157, `receive()` reverts when uninitialized.** This closes the ordinary prefunding path.
`SELFDESTRUCT`-forced ETH still gets through, which is unavoidable, but line 149 makes it
harmless.

**Lines 166–191, `onMigrate`.** The F501/F502 family from the June audit is not relevant here.
What is worth checking: the caller guard is `msg.sender != token || token == address(0)`
(line 167), and `token` can only be set once by the Safe. The `count > MAX_SUPPLY - migratedTotal`
guard (line 169) is unreachable for legitimate migration, since only 9,998 punks exist to migrate
against a cap of 10,000. The push at line 179 copies no returndata, and a failed push becomes a
`pending` credit (line 184) instead of a revert.

**Lines 225–226, participation cap.** F-2 (low, closed). Participation payouts used to have no
cap, so a tree summing to more than `participationTotal` would have paid the excess out of the
base reserve. `participationPaid` now caps the total, and a claim that would exceed it reverts
`ParticipationCapExceeded`.

**Line 223, the leaf binds `distributionChainId`, not `block.chainid`.** R-04 (informational).
Deliberate change from the F401 remediation. On a chain split the leaf still verifies on both
branches, where `block.chainid` would have failed on the fork. That only affects fork chains
whose ETH is worthless, and in exchange a legitimate chain-ID change cannot brick claims.

F401's residual is unchanged: the leaf binds no contract address, so two distributors on the same
chain against the same tree would accept each other's proofs. Not reachable in a single-instance
deployment, but it is the reason the tree must never be reused.

**Lines 215 and 240, the `to` parameter on both claim functions.** F101 (low, remediated before
V2). Eligibility is bound to `msg.sender`; `to` only redirects the payout, so a contract wallet
that cannot receive ETH is not stranded. Check that eligibility and destination really are
separate. That is the whole point of the fix.

**Whole file, R-03 (informational).** There is no recovery path if `initialize` is never
executed. `rewards` is immutable on the token side and `initialize` is one-shot, so a Safe that
cannot execute leaves the deployment permanently unusable and it must be redeployed. No user
funds are at risk. This is correct fail-closed design; it is flagged so you know the recovery is
redeployment rather than looking for an unlock.

---

## 2. `src/PackedDescriptorV2.sol`, 118 lines

Short, and the easiest of the four to gain confidence in.

### What it is responsible for

Mapping each token ID in 10000–19999 to its trait indices and type, from five packed bytes per
token stored across three SSTORE2 chunks.

### Invariants it must hold

1. Every token ID in range returns the same traits the offchain fixtures specify.
2. The three data chunks cannot be substituted after deployment.
3. No token ID outside 10000–19999 returns data.

### Read closely

| Lines | Why |
| --- | --- |
| 12–14 | The three chunk codehash commitments, hardcoded. |
| 27–35 | Constructor. Verifies all three codehashes before storing the pointers. |
| 37–44 | `getTypeId`. Zombie, ape, and alien come from the base code, the human types from two bits. |
| 46–77 | `getTraits`. The bit unpacking and lookup-table indexing. |
| 84–99 | `_readByOffset`. Raw assembly `extcodecopy`. |

### Findings inline

**Lines 12–14 and 27–35, codehash commitments.** This is what makes F301 from the June audit
irrelevant here. That finding was about `lock()` renouncing ownership with no completeness check,
bricking storage. **This contract has no owner and no setters at all.** The chunks are
`immutable` and verified against hardcoded codehashes at construction. There is no lock function,
so there is no premature-lock path.

The project's own notes carried F301 as the top pre-mainnet blocker for a while. It targeted the
V1 `ArtStorage` and `Descriptor` contracts, which never reached mainnet and are now deleted.

**Lines 84–99, `_readByOffset` assembly.** Worth reading carefully because it is the only
assembly in the deploy set apart from the distributor's base push. `extcodecopy` reads from
`add(localOffset, 1)`, skipping the SSTORE2 `STOP` prefix byte. Check that the chunk-boundary
arithmetic at lines 85–88 cannot read across a chunk edge for any token in range.

**Line 80, range check.** `_record` rejects IDs outside `TOKEN_ID_MIN`/`TOKEN_ID_MAX` before
any read.

---

## 3. `src/RendererV2.sol`, 496 lines

The longest file, but the lowest risk: it is `view`-only and touches no money.

### What it is responsible for

Reading direct-RLE trait data through SSTORE2, compositing layers, and producing SVG output and
the full `tokenURI` JSON metadata. Its two external entry points are `tokenURI` (line 77) and
`renderSVGWithBackground` (line 115), which returns the same SVG the `tokenURI` image embeds.

### Invariants it must hold

1. Every token in 10000–19999 renders without reverting.
2. The art blob cannot be substituted after deployment, and the descriptor it reads is the
   verified `PackedDescriptorV2`.
3. Rendering cannot exceed the block gas limit for any token.
4. No index derived from descriptor data can read out of bounds.

### Read closely

| Lines | Why |
| --- | --- |
| 53 | `ART_DATA_CODEHASH`, the art blob commitment. |
| 62–69 | Constructor. Verifies the art blob codehash and that the descriptor address holds code. |
| 281–287 | `_getTraitRLE`. Offset table lookup into the art blob. |
| 299–336 | `_compositeLayer`. The RLE decode loop and pixel bounds. |
| 373–454 | `_generateSVG`. The rect emission loop, where the O(n²) concern lives. |

### Findings inline

**Lines 53–69, constructor commitments.** The art blob is pinned here by codehash, so a mutated
or swapped art payload is rejected. The three descriptor chunks are pinned by
`PackedDescriptorV2`'s own constructor, not here. The renderer accepts any descriptor address
that holds code. What binds it to the real descriptor is the deployment: the descriptor address
is a constructor argument, so it is part of the renderer's CREATE2 address, and
`VerifyMainnet.s.sol` requires `descriptor()` to equal the planned `PackedDescriptorV2` address
whose code matches the local compile.

**Lines 247, 414, 428, `abi.encodePacked` accumulation in loops.** F502 (medium, deferred).
Real, but its severity collapsed with V2: worst-case `tokenURI` measured 3,894,824 gas on token
13016, down from 28.1M in V1. The 30M block limit is no longer close. Deliberately not optimised.

**Lines 101 and 109, double Base64.** F505 (low, deferred). The SVG is Base64-encoded, then the
whole JSON is encoded again, doubling peak memory. Same reasoning as F502: measured and
acceptable.

**Line 200, trait metadata read once.** F503 (low, fixed by the V2 rewrite). The V1 renderer
read the entire ~1.6KB metadata blob once per visible trait. This version reads it once outside
the loop and passes it in. Worth confirming as you read that the hoist is genuinely outside the
attribute loop at line 237.

**Line 477, `_alphaToDecimal`.** F601 (low, informational). Quantizes `fill-opacity` to two
significant figures, so the rendered colour of the ~1,014 semi-transparent punks differs by up to
one least-significant bit from the original PNG. Perceptually equal and consistent with the
verification kit's "max 3/64" result, but it means "byte-exact reproduction" is the wrong phrase
for those tokens. This is a wording-honesty note for public copy, not a bug.

**Line 158, `_getTraitMeta`.** Check the bounds handling on `traitIndex`. This and
`_getTraitRLE` are where a malformed descriptor record would surface, and the descriptor's own
data is codehash-committed, so the question is whether the code would fail safely if it were not.

---

## 4. `src/ExpansionPunksOnchainV2.sol`, 167 lines

Until 2026-10-25 this was a three-line wrapper over a separate `ExpansionPunksOnchain` base. The
base is now folded into this file. The migration logic is the most-reviewed code in the set, but
it changed in the August remediation and again in October, so it is not the file the June audit
read.

### What it is responsible for

Burn-to-mint migration from the legacy collection with the token ID preserved, and notifying the
distributor once per migration transaction.

### Invariants it must hold

1. A legacy token can only be migrated by its owner.
2. Migration is atomic: either the legacy token reaches the dead address and the new token mints,
   or nothing happens.
3. The new token ID always equals the burned one.
4. A reward-hook failure can never revert or block a migration.
5. No migration can occur before the distributor is funded and bound to this token.

### Read closely

| Lines | Why |
| --- | --- |
| 25–27 | `REWARDS_CALL_GAS_LIMIT = 250_000`, `MAX_BATCH_SIZE = 25`, and the 50,000 failure reserve. |
| 63–74 | Constructor. The rewards code and codehash commitment. |
| 84–99 | `migrate` and `migrateBatch`. Note the readiness check precedes migration. |
| 105–114 | `_notifyRewards`. The gas floor and the best-effort raw call. |
| 119–121 | `_requireRewardsReady`. |
| 124–140 | `_migrate`. The actual burn and mint. |

### Findings inline

**Line 68, constructor codehash commitment.** V2-04 (medium, closed). The audited version
accepted any address with code as the rewards contract, so a counterfeit returning correct getter
values passed every script guard. Now the token requires code at `_rewards` and stores the
distributor's exact runtime codehash immutably. Both halves matter: a funded EOA has the
empty-code hash, so a hash match alone would accept one, and the `code.length` check is what
rejects it. There is no zero-address mode any more. A token without a distributor cannot be
deployed.

**Lines 119–121, `_requireRewardsReady`.** The second half of the V2-01 fix. It calls
`rewards.token()` and reverts `RewardsNotInitialized` unless the distributor has been initialized
and bound back to this contract. Two things worth verifying as you read:

1. It runs *before* `_migrate` in both paths (lines 85 and 94), so a failed check cannot leave
   a legacy token burned.
2. The call target is trusted. Its code was checked against `rewardsCodehash` at construction
   (line 68), and code at an address cannot change afterwards.

**Lines 105–114, `_notifyRewards` and the missing retry.** F-1 (medium, closed). The previous
version stored a count for each failed hook and let anyone replay it through `retryRewards`. That
count was the storage a seeded clone could pre-fill to drain the pools. The retry path is gone. A
hook failure now emits `RewardsHookFailed` and is final, as the comment at lines 101–104 says.
R-02, the gas-floor asymmetry between `_notifyRewards` and `retryRewards`, went with it. The
floor at line 107 accounts for the EIP-150 63/64 rule plus the reserve.

**Lines 130–133, the burn and mint.** F201 (informational, June audit). Migration assumes the
legacy `transferFrom` moved the token and never re-checks ownership afterwards. The audit's own
follow-up rejected the exploit path: EVM transaction atomicity rolls the legacy transfer back if
the mint reverts, and the legacy contract is a known-good ERC721. Left as-is.

**Line 106, `count == 0` early return.** Worth noting because it makes `migrateBatch([])`
harmless. An empty batch calls no hook and emits no event.

---

## What this pack does not cover

- Gas measurement. Every figure quoted here comes from the test suite, not from a fresh run.
- The Merkle tree contents, the participation rubric, and the exclusions list.
- The deployment scripts. `script/lib/MainnetRelease.sol` sets every immutable constructor
  argument, `script/DeployMainnet.s.sol` creates the eight contracts through the CREATE2 factory,
  and `script/VerifyMainnet.s.sol` checks them read-only. `docs/mainnet-deployment-runbook.md`
  is the operational document.
- The website.

## If you find something

Report it as [`SECURITY.md`](../SECURITY.md) describes. A blocking finding stops the release,
and the contracts reopen.
