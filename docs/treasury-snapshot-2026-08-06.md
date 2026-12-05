# Treasury snapshot — 2026-08-06 (pre-swap)

Updated pass over the DAO treasury for the signer session. Supersedes
`docs/treasury-snapshot-2026-07-17.md` as the current working estimate.

**This is not the authoritative snapshot.** The USDC figure is a simulated quote, not a realised
swap. The snapshot that fixes the pools must be taken *after* the consolidation transactions
settle, because `fundingTarget` becomes a constructor immutable and has to match the money that
actually exists.

Safe: `0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c`
Block: **25,698,052**

## Liquid assets

| Asset | Balance | ETH value | Basis |
| --- | ---: | ---: | --- |
| ETH | 15.560062261019634885 | 15.560062261019634885 | `eth_getBalance` |
| WETH | 22.578704054875355968 | 22.578704054875355968 | `balanceOf` |
| USDC | 26,684.644243 | 13.989739160527862980 | Uniswap V3 QuoterV2, 0.05% pool |
| **Total** | | **52.128505476422853833** | |

The USDC line is an `eth_call` simulation against the quoter for the full balance. It is not a
guaranteed minimum and it moves every block. Re-quote before proposing the swap.

### Movement since July

| | 2026-07-17 | 2026-08-06 | Change |
| --- | ---: | ---: | ---: |
| Total liquid | 52.607959659434618769 | 52.128505476422853833 | **−0.479454** |

ETH and WETH balances are unchanged to the wei. The entire movement is the USDC leg: ETH has
appreciated against USDC, so the same 26,684.644243 USDC now buys 0.4795 ETH less than the July
quote assumed.

Every reward figure circulated on the July basis is therefore slightly high.

## Excluded

- **0.12125 BLURPOOL** (`0x0000000000A39bb272e79075ade125fd351887Ac`). Verified present. Still
  excluded pending confirmation of the withdrawal path. Would take the total to
  52.249755476422853833.
- **XPUNK and xXPUNK** — collection inventory, not reward liquidity. See below; the position is
  larger than previously recorded.
- **CryptoPunk #2321** — governed separately under the stewardship pledge.
- Dust and unsolicited tokens.

## Projected pools

For distributable tally `T` after the two 5 ETH XIP 24 milestones:

`T = 52.128505476422853833 − 10 = 42.128505476422853833 ETH`

Both branches of the locked grant policy, computed in wei with supporting costs absorbing the
remainder:

| Bucket | 12 ETH target | 25% fallback |
| --- | ---: | ---: |
| Base reward (40%) | 16.851402190569141533 | 16.851402190569141533 |
| Participation reward (30%) | 12.638551642926856149 | 12.638551642926856149 |
| Grants | 12.000000000000000000 (28.48%) | 10.532126369105713458 (25.00%) |
| Supporting costs | 0.638551642926856151 (1.52%) | 2.106425273821142693 (5.00%) |
| **Reconciles to the wei** | yes | yes |

Derived contract inputs, identical under both branches:

| Parameter | Value |
| --- | ---: |
| `fundingTarget` (base + participation) | `29489953833495997682` wei |
| `basePerPunk` (base ÷ 10,000) | `1685140219056914` wei |
| Base division remainder retained | `1533` wei |

### The grant branch does not affect holder rewards

Worth stating plainly, because it changes how much deliberation the decision deserves.

Base and participation are both fixed percentages of `T`. They come out **identical under both
branches** — 16.8514 and 12.6386 ETH. The grant decision only moves money between the grants
bucket and supporting costs. It does not change what any holder receives, and it does not change
`fundingTarget` or `basePerPunk`.

The real trade-off is between funding ecosystem grants at the promised 12 ETH and leaving a
larger buffer for wind-down execution costs. At the 12 ETH target the supporting bucket is
0.6386 ETH, against 2.1064 under the proposal percentages. If the remaining execution costs —
conversions, gas, raffle and grant administration — are expected to exceed roughly 0.6 ETH, the
12 ETH target does not leave enough and the fallback is the safer choice.

That is a budgeting question, not a rewards question.

## Collection inventory — larger than previously recorded

The DAO's own punks were recorded as "~30". That figure came from adding the XPUNK and xXPUNK
balances as though both were 1:1 with a punk. They are not.

| Holding | Balance | Punk equivalent |
| --- | ---: | ---: |
| Legacy punks held directly by the Safe | 6 | 6 |
| XPUNK (NFTX vault token) | 4.140100000000000002 | 4.1401 |
| xXPUNK (NFTX inventory stake) | 26.378348557245014497 | **37.5465** |
| **Total XPUNK-denominated** | | **41.6866** |

`xXPUNK` is an NFTX inventory-staking share, not a vault token. Its share value is
**1.423384382763392303 XPUNK per xXPUNK** — four years of accrued vault fees since the position
was opened. Unstaking 26.3783 xXPUNK yields 37.5465 XPUNK, not 26.3783.

Redemption costs a fee on top of the punk itself: 2% for a random punk, 3% to choose which one.

| Route | Punks redeemable | XPUNK consumed |
| --- | ---: | ---: |
| Random redeem (2%) | 40 | 40.80 |
| Target redeem (3%) | 40 | 41.20 |

**So the DAO can put roughly 46 punks into the raffle — 40 redeemed plus the 6 held directly —
not the ~30 the plan assumes.**

Verified: NFTX vault ID 255 at `0x1a84cb84603d045efc7c09c03c4a179145094927`, `assetAddress()`
returns the legacy ExpansionPunks contract, and the vault holds 174 punks against a 174 XPUNK
supply, so it is fully backed 1:1. The xToken is
`0x4e4a158159e35cCE9c94344D503091d8B2a90952`. The Safe's inventory-staking timelock expired in
June 2022, so nothing blocks unstaking.

### What this implies for the raffle

The raffle plan promises 10 punks per month for three months. That is 30, and the DAO has enough
for it comfortably — but the punks are not sitting in the Safe ready to transfer. Getting them
there needs two steps that cost gas and take time:

1. Unstake xXPUNK to XPUNK through NFTX inventory staking.
2. Redeem XPUNK for actual NFTs, paying the 2% or 3% fee.

Random redemption is cheaper; targeted redemption lets you choose which punks are raffled, which
may matter if some are notably more desirable than others. That is a presentation decision worth
making deliberately rather than defaulting to whichever is cheaper.

Do not announce a raffle schedule before the punks are actually held as NFTs.

## Reproduction

```powershell
$rpc = 'https://ethereum-rpc.publicnode.com'
$safe = '0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c'
cast balance $safe --rpc-url $rpc
cast call 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2 'balanceOf(address)(uint256)' $safe --rpc-url $rpc
cast call 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 'balanceOf(address)(uint256)' $safe --rpc-url $rpc
cast call 0x0000000000A39bb272e79075ade125fd351887Ac 'balanceOf(address)(uint256)' $safe --rpc-url $rpc
cast call 0x1a84cb84603d045efc7c09c03c4a179145094927 'balanceOf(address)(uint256)' $safe --rpc-url $rpc
cast call 0x4e4a158159e35cCE9c94344D503091d8B2a90952 'balanceOf(address)(uint256)' $safe --rpc-url $rpc
cast call 0x3E135c3E981fAe3383A5aE0d323860a34CfAB893 'xTokenShareValue(uint256)(uint256)' 255 --rpc-url $rpc
cast call 0x1a84cb84603d045efc7c09c03c4a179145094927 'vaultFees()(uint256,uint256,uint256,uint256,uint256)' --rpc-url $rpc
cast call 0x0d0167a823c6619d430b1a96ad85b888bcf97c37 'balanceOf(address)(uint256)' $safe --rpc-url $rpc
```

`vaultFees()` returns mint, random redeem, target redeem, random swap, target swap — currently
5%, 2%, 3%, 2%, 5%.
