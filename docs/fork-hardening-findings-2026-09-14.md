# Mainnet fork hardening — findings

> **Historical record, partly superseded.** This is the 2026-09-14 run as it stood then. Since 2026-10-25:
> - The release-authority layer is gone: `release/release-manifest.json`, the validator signer, `finalize-release-manifest.mjs` and `PrepareSafeInitialization` are deleted. The deploy path is `script/DeployMainnet.s.sol` and `script/VerifyMainnet.s.sol`, and `test/fork/MainnetReleaseFork.t.sol` covers it. See the [mainnet deployment runbook](mainnet-deployment-runbook.md).
> - `retryRewards` is removed from the contracts, so the recovery paths that mention it no longer exist.
> - Some test files named below were renamed or deleted.
> - The 13.3717 ETH participation figure is placeholder economics. The final pool is in [`treasury-snapshot-final.md`](treasury-snapshot-final.md).
>
> The measurements about gas, stranded punks and real mainnet state still hold.

Run date: 2026-09-14
Fork block: **25,968,000** (`0x6ad72884dd92e36d6ec25c56bfdb719fc70525516f85ab4902b974de4d3631b1`)
Suite: `test/fork/` — 31 tests plus 2 invariant campaigns, all passing.
Full repo suite: 291 passing, 0 failing.

Every figure below was produced by executing against real mainnet state, not by
reasoning about it. Nothing was deployed to any real network.

## Decisions this unblocks

1. **`BASE_PUSH_GAS_LIMIT = 50_000` is adequate. Do not change it.** No current
   holder fails the base push for gas reasons. The two that fail reject ETH at any
   gas limit, so a larger constant would not help them.
2. **Leave `apps/web` on gas estimation; do not hardcode a limit.**
   `eth_estimateGas` executes the real path and cannot under-fund the reward
   hook. The defect found was a stale comment claiming 1,026,080 gas for a
   25-token batch; the real figure is 2,527,443. Corrected in
   `apps/web/lib/migration-contracts.ts`.
3. **The 177 punks in the NFTX vault need a community call to action**, well
   before the 365-day reward window closes. See "Stranded punks".
4. **The consolidation runbook's step C claim is confirmed.** It can be signed as
   written.
5. **Re-derive the treasury pools, and retire the 12 ETH grant target.** At this
   block the consolidated total is 48.911 ETH, which makes the 12 ETH grant
   branch arithmetically infeasible (supporting would be -0.3266 ETH). See
   `docs/treasury-rederivation-2026-09-14.md`.
6. **Slippage tolerance is not an MEV decision at this trade size.** Sandwiching
   the consolidation swap loses money at every size. Pick the tolerance for
   price drift between proposal and execution instead.

## 1. The unit suite measures the wrong counterparty

`test/ExpansionPunksOnchain.t.sol:16` stands the legacy collection in as
`contract MockOldPunks is ERC721` — a plain OpenZeppelin ERC721. Real legacy
answers `supportsInterface(0x780e9d63) == true`: it is **ERC721Enumerable**, and
maintains owner and global token indexes on every transfer.

Measured cost of the one call migration depends on,
`oldContract.transferFrom(holder, DEAD, tokenId)`:

| Counterparty | Gas |
| --- | --- |
| Real legacy (ERC721Enumerable) | **72,577** |
| `MockOldPunks` (plain ERC721) | 28,738 |
| Understatement | **43,839 (2.52x)** |

Test: `test/fork/MockVsRealLegacy.t.sol`.

Consequence: every migration gas figure in the unit suite is optimistic by that
margin per token. Nothing in the contract is wrong; the measurements were.

## 2. Real gas envelope

Measured against real legacy, real renderer, real distributor
(`test/fork/MigrationTruth.t.sol`):

| Operation | Gas |
| --- | --- |
| `migrate()` single | 229,269 |
| `migrateBatch(2)` | 187,290 (93,645/token) |
| `migrateBatch(5)` | 441,741 (88,348/token) |
| `migrateBatch(10)` | 865,827 (86,582/token) |
| `migrateBatch(7)` | 611,375 (87,339/token) |
| Reward-hook reserve required after the loop | 303,968 |
| **Suggested limit for a 25-token batch** | **2,527,443** |

`InsufficientGasForRewardHook` cannot fire under wallet-estimated gas at these
costs. A full 25-token batch sits at roughly 8% of a 30M block.

Worst-case render after migration (token 13016): **3,921,995 gas**, 17,849-byte
URI. Comfortably inside a block.

## 3. Holder census

Built by `scripts/fork/build-census.mjs` via Multicall3 at the pinned block.
Output: `test-output/fork/holder-census.json`, `fork-inputs.json`.

```text
distinct owners            3,193
  EOAs                     3,053   holding 9,165 punks
  accounts with code         140   holding   835 punks
tokens at 0x...dEaD            2   permanently unmigratable
tokens at treasury Safe        6   (docs record 5 reserves)
largest holder             0x66cad7b8... with 289 punks
holders with >25 punks        39   (multi-batch migrations)
```

Two things worth flagging.

**The treasury Safe holds 6 punks, not the 5 recorded.** `docs/mainnet-deployment-runbook.md`
records five reserve mints. The sixth is unexplained and should be reconciled
before the treasury snapshot.

**126 of the 140 code-carrying holders are EIP-7702 delegated EOAs**, holding
632 punks. Their code is exactly 23 bytes: `0xef0100 || delegate`. Observed
delegates include `0x7702cb554e6bfb442cb743a7df23154544a7176c` and
`0x63c0c19a282a1b52b07dd5a65b58948a07dae32b`.

EIP-7702 postdates this contract's design and no mock captures it. It was the
single most plausible source of a silent reward failure, which is why it was
measured rather than assumed. Result: **all 126 accept the base push at 50,000
gas.** No action needed.

## 4. Base-reward push: who fails

`test/fork/ReceiveCostCensus.t.sol` replays the exact push
(`call{value: amount, gas: 50_000}("")`) against all 140 code-carrying holders,
then binary-searches the true requirement for any that fail.

```text
holders tested                 140
failing at 50,000 gas            2
punks behind them              178
failing at ANY gas limit         2   (searched to 2,000,000)
```

| Holder | Punks | What it is | Needs |
| --- | --- | --- | --- |
| `0x1A84CB84603D045eFC7c09c03C4a179145094927` | 177 | NFTX-style ERC20 vault, `XPUNK`, `totalSupply 177e18` | rejects ETH at any gas |
| `0x76BE3b62873462d2142405439777e971754E8E77` | 1 | Parallel TCG NFT contract (`name() = "parallel"`) | rejects ETH at any gas |

Because both reject ETH unconditionally, **raising `BASE_PUSH_GAS_LIMIT` would
not help either one.** The constant is correctly sized. Keep it.

This census predicted the full-sweep outcome exactly: forced-migration pending
came to 317,355,310,000,000,000 wei, which is precisely 178 × `basePerPunk`.

## 5. Stranded punks

`vm.prank` can force any address to migrate, so the sweep runs in two modes. The
distinction matters: reporting only the forced number would overstate how much of
the base pool is ever claimed.

```text
arithmetic mode (forced)     9,998 migrate
realistic mode (can call)    9,809 migrate, 189 stranded
expected latch inflow        336,967,155,000,000,000 wei (~0.337 ETH)
```

Stranded set, by holder:

| Holder | Punks | Assessment |
| --- | --- | --- |
| `0x1A84CB84…` | 177 | **NFTX vault #255.** `assetAddress()` is the legacy collection, `allowAllItems() = true`, and `redeem`/`mint`/`swap` are present. Recoverable: XPUNK holders can redeem to an EOA, then migrate. Not automatic. |
| `0x7722e5Ed…` | 4 | CWIA proxy with an `owner()`. Owner can likely trigger migration. |
| `0x…dEaD` | 2 | Permanent. Already known. |
| `0x1b23f477…` | 2 | CWIA proxy with an `owner()`. Likely recoverable by owner. |
| `0xBBD1349E…` | 2 | No `owner()`. Unassessed. |
| `0x130F0002…` | 1 | Has `owner()`, 9,212-byte contract. Likely a smart wallet. |
| `0x383BA7e1…` | 1 | `name() = "Punk #1168"` — a per-punk wrapper NFT. |
| `0x3DA8eAC9…` | 1 | EIP-1167 minimal proxy with an `owner()`. Likely recoverable. |
| `0x76BE3b62…` | 1 | Parallel TCG contract. Effectively lost. |

**189 is a conservative ceiling, not a forecast.** The classifier treats any
contract without a Safe-like `getThreshold()` as unable to migrate. Most of the
small entries are owner-controlled proxies whose owners could act. The hard core
is the 177-punk NFTX vault plus the 1 punk in Parallel.

The NFTX vault deserves explicit communication. Those 177 punks migrate only if
XPUNK holders redeem first, and redemptions after `REWARD_WINDOW` (365 days) take
the `LateMigration` branch and earn no base reward at all.

## 6. Pool closure

Arithmetic mode reconciles **to the wei** (`test/fork/FullPopulationSweep.t.sol`).
Placeholder economics: funding target 31.20065 ETH, participation 13.3717 ETH,
consistent with XIP 25's 40/30/25/5 split and the current tree.

```text
tokens migrated            9,998
funded base pool           17,828,950,000,000,000,000 wei
basePerPunk                 1,782,895,000,000,000 wei
paid                       17,508,028,900,000,000,000 wei
pending                       317,355,310,000,000,000 wei
integer-division dust               0 wei
never-claimable base        3,565,790,000,000,000 wei  (the 2 at DEAD)
forced ETH at deploy              577,021,548,053,172 wei
distributor residual       13,693,198,121,548,053,172 wei
```

Verified identities: `paid + pending == basePerPunk × 9,998` exactly, and
`residual == forcedEth + participation + unclaimableBase + dust + pending` exactly.
`deferredNotifications == 0` — the 250,000-gas reward hook never tripped across
9,998 migrations.

**Forced ETH is real and the contract tolerates it.** The fork-deployed
distributor landed on an address already holding 577,021,548,053,172 wei of
mainnet dust. `basePerPunk` derives from `fundingTarget`, never from balance, so
the economics were unaffected — exactly as the runbook claims. This was found by
accident and is worth keeping as a regression check.

## 7. Adversarial holders

`test/fork/AdversarialHolders.t.sol`, all against real legacy state. Every case
behaves as designed:

| Holder behaviour | Outcome |
| --- | --- |
| Burns 40,000 gas in `receive` | Paid directly, nothing pending |
| Burns 400,000 gas in `receive` | Push fails, full reward in `pending[]`, recovered via `withdrawPending(to)` |
| Reverts on `receive` | Migration still succeeds, reward held as pending |
| **Reenters `migrate` from `receive`** | **Reentry rejected.** One token migrated, `totalYear1 == 1`, second punk untouched |
| Returns a 60,000-byte payload from `receive` | Paid normally, accounting intact |

The reentrancy result is the one worth stating plainly: during the base push the
token's `nonReentrant` guard is held while `RewardsDistributor.onMigrate` carries
no guard of its own. That window is real, and it is closed.

## 8. Treasury Safe as migrator

`test/fork/SafeMigrator.t.sol`. Real `execTransaction` via the on-chain
approved-hash scheme — each owner impersonated through `approveHash`, then v=1
signatures sorted ascending. No key material.

```text
Safe version        1.3.0
owners              8
threshold           4
nonce               82
punks held          6
```

Both transactions executed: `setApprovalForAll`, then `migrateBatch` of all 6.
All 6 legacy punks moved to DEAD, all 6 V2 tokens owned by the Safe, and the
base reward of 10,697,370,000,000,000 wei was **received directly** — nothing
pending. The DAO's own treasury is not at risk from the push limit.

Minimum forwarded gas for the Safe to accept ETH: **4,100 cold, 100 warm.**

## 9. Consolidation rehearsal

`test/fork/SafeConsolidationFork.t.sol`, through real `execTransaction` against
real Uniswap V3 liquidity. Approve → `exactInputSingle` → `withdraw`, with
selectors asserted (`0x04e45aaf`, `0x2e1a7d4d`) so the wrong-router mistake the
document warns about cannot pass silently.

**Step C is confirmed by execution.** WETH9 pays out with
`msg.sender.transfer(wad)`, forwarding only 2,300 gas. Measured Safe receive cost:
4,100 cold — above the stipend — but 100 warm. Inside a real `execTransaction`
both the Safe and its singleton are already warm, and **the unwrap succeeds.**
The document's reasoning was right; it is now verified rather than argued. A
failing `cast call --trace` here is indeed a simulation artifact.

State at the fork block, and the number that matters:

```text
ETH                  15.560062261019634885
WETH                 22.578769054875355968
USDC                 26,684.644243
USDC quote           10.772527920243513359 WETH
consolidated total   48.911359236138504212 ETH
```

**The USDC balance now quotes 10.7725 WETH.** `docs/safe-phase-a-consolidation.md`
recorded 13.9318 WETH at block 25,697,352 — this is **3.159 ETH lower, a 22.7%
drop**, on top of the 0.5374 ETH gap that document already flagged against July.
Consolidated total would be 48.911 ETH against the July snapshot's 52.608 core
liquid.

Every pool figure must be re-derived from a post-swap snapshot. Do not carry any
number forward from July or August.

## 10. False green fixed

`test/MainnetForkMigration.t.sol` opened with
`if (bytes(rpc).length == 0) return;` and `MAINNET_RPC_URL` was absent from
`.env`. The test passed while executing nothing. Demonstrated:

```text
with MAINNET_RPC_URL set     1,713,527 gas
with it unset                    3,634 gas
```

`MAINNET_RPC_URL` is now in `.env` (mirroring the archive endpoint already in
`scripts/rewards/.env`) and the test is pinned to block 25,968,000 to share the
RPC cache.

## Harness note

One harness bug is worth recording because it will recur. `0x3DA8eAC9…` has a
fallback that returns **successfully with empty data** for an unknown selector.
Solidity's `try/catch` does not catch return-data decode failures, so
`try ISafeLike(a).getThreshold()` propagates a revert and killed the sweep. Any
code probing arbitrary holder contracts must use a low-level `staticcall` and
check `returndata.length` before decoding.

## 11. State growth — migration cost is flat

`test/fork/StateGrowth.t.sol` holds the holder profile fixed and varies only
DEAD's enumeration depth, measuring each call in isolation.

| Measurement | Shallow (DEAD = 2) | Deep (DEAD = 6,808) | Delta |
| --- | --- | --- | --- |
| `legacy.transferFrom` to DEAD | 68,510 | 65,710 | **-2,800** |
| `migrate()` end to end | 218,905 | 214,105 | **-4,800** |

Cost does not grow as DEAD fills; both measurements come in slightly *cheaper*
deep, consistent with warm access rather than any depth effect.
ERC721Enumerable appends with a push and removes with swap-and-pop, both O(1),
and the real 2021-era implementation behaves accordingly.

This supersedes an earlier reading of the sweep's first/last samples (85,084 vs
157,063). Those compare *different holders* at different points, so the spread is
holder-specific state. It is not a refund-cap artifact either: `gasleft()` deltas
are unaffected by refunds, which are applied at transaction end.

## 12. MEV envelope for the consolidation swap

`test/fork/MevEnvelope.t.sol` runs a real sandwich — attacker front-runs
USDC→WETH, the Safe swaps, attacker back-runs WETH→USDC — scanning front-run
sizes from 1,000 to 1,000,000 USDC against real pool liquidity, for each
candidate slippage tolerance.

```text
victim swap              26,684.644243 USDC
unsandwiched quote       10.772527920243513359 WETH
attacker gas at 20 gwei  0.0052 ETH  (~12.88 USDC equivalent)
```

| Tolerance | Best attacker net | Front-run size that breaches minOut |
| --- | --- | --- |
| 0.10% | **-0.793206 USDC** | 250,000 USDC |
| 0.25% | **-0.793206 USDC** | 500,000 USDC |
| 0.50% | **-0.793206 USDC** | 1,000,000 USDC |
| 1.00% | **-0.793206 USDC** | not breached within scan |
| 2.00% | **-0.793206 USDC** | not breached within scan |
| 5.00% | **-0.793206 USDC** | not breached within scan |

**The sandwich is unprofitable at every size and every tolerance**, before gas is
even counted. The reason is structural: the attacker pays the pool's 0.05% fee
twice on the round trip, which exceeds the price impact a ~$26.7k swap creates in
a pool this deep. The best outcome available is the smallest probe, and it still
loses money.

Practical consequence: **choose the tolerance for price drift, not for MEV.** The
Safe's multi-signature collection takes time, and the quote moves between
proposal and execution — that is the real risk. A 0.5% tolerance leaves room for
normal drift and would require a 1,000,000 USDC front-run to breach, which loses
the attacker money anyway.

Caveat: valid for this block's tick layout and this trade size. Re-run before
signing if either changes materially.

## 13. Frontend calldata replay and drift guard

`test/fork/FrontendCalldata.t.sol` pushes the exact calldata `apps/web` builds
through the real migration path. Constants are extracted from the shipped
TypeScript by `scripts/fork/extract-web-constants.mjs` rather than copied into
the test, so drift is actually caught.

```text
web maxMigrationBatchSize  25   ==  contract MAX_BATCH_SIZE  25
sets an explicit gas limit  no  (estimation, which is correct)
selectors  setApprovalForAll 0xa22cb465
           migrate           0x454b0608
           migrateBatch      0x0c794a6d
full-cap batch as the app sends it   2,265,279 gas, 868 calldata bytes
```

The contract rejects an oversized batch, so the UI cap is not the only backstop.

The measured 2,265,279 sits below the 2,527,443 envelope figure in section 2,
which carried deliberate headroom. Both are recorded; the envelope figure is the
conservative one.

## 14. Invariants over real actors

`test/fork/MigrationInvariants.t.sol` drives randomised migrations and both
recovery paths (`retryRewards`, `withdrawPending`) from an actor set of 120 real
census holders.

```text
invariant_migrationAccountingHolds   24 runs, 576 calls, 0 reverts
invariant_noTokenMigratesTwice       24 runs, 576 calls, 0 reverts
```

Invariants asserted:

1. `totalMigrated <= 9,998` — never more than the reachable supply.
2. `rewards.totalYear1() == token.totalMigrated()` — credited exactly once.
3. `legacy.balanceOf(DEAD) == totalMigrated + 2`.
4. ETH that left the distributor equals credited minus outstanding pending, with
   forced ETH added back since it was never part of the funding.
5. **`rewards.balance >= participationTotal + totalPending`** — the participation
   pool is never raided to pay base rewards, no matter how many have been pushed.

Invariant 5 is the one worth keeping permanently. It is the property that would
break first if base accounting ever went wrong, and it is the one holders would
feel.

## Limitations

These results do not cover:

- **The release-authority layer.** `release/release-manifest.json` carries
  `launchBlocked: true` and null economics; `PRODUCTION_VALIDATOR_SIGNER` is
  `address(0)` by design; `sweep-authorization.json` and
  `release-validation-receipt.json` do not exist; and
  `finalize-release-manifest.mjs` refuses to emit an unblocked manifest. The
  production deploy scripts therefore cannot run on any chain, and the fork
  stack builds the same contracts directly instead. The `ValidationReceipt`
  machinery — whose only caller is `PrepareSafeInitialization.s.sol:20` — has no
  fork coverage.
- **Real signer behaviour.** `approveHash` is not owners signing EIP-712 in a
  wallet. Hardware blind-signing, Safe UI calldata decoding, and the Transaction
  Service queue are untested. The runbook's core control — a second person
  decoding the calldata — is a human control no fork exercises.
- **Mempool reality.** anvil mines instantly. No reorgs, replacements, stuck
  nonces, or gas spikes, so "abort if pending or replaced" cannot be rehearsed.
- **Etherscan verification** and **real gas cost** against the 4 ETH XIP 24 gas
  budget.
- **Latch and sweep behaviour**, which exists only under `vm.warp`. Latch-pot
  size depends on real claim rate over a year.
- **The MEV envelope is valid for this trade size and this block only.** A larger
  swap, a thinner pool, or a different fee tier could flip the conclusion.
- **The invariant campaign is modest** — 24 runs at depth 24 over 120 of the
  3,193 holders. It is a regression guard, not an exhaustive search. Raise the
  runs if the reward logic changes.
- **The stranded-set classifier is conservative.** Any contract without a
  Safe-like `getThreshold()` is treated as unable to migrate, so 189 is a ceiling.
  Several entries are owner-controlled proxies whose owners could act.

## Reproducing

```powershell
node scripts/fork/build-census.mjs --block 25968000
node scripts/fork/extract-web-constants.mjs
forge test --match-path 'test/fork/*' --gas-limit 18446744073709551615
```

Regenerate `web-constants.json` whenever `apps/web/lib/migration-contracts.ts`
changes, or the drift guard checks a stale snapshot.

The first census run takes a few minutes (3,193 `eth_getCode` calls with
rate-limit backoff); phase 1 is cached per block. The first sweep run took 73
minutes while populating Foundry's RPC cache and under 2 seconds on every run
after. Keep the block pin fixed or the cache is invalidated.
