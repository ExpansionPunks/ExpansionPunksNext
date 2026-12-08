# Treasury Snapshot - 2026-07-17

Safe: `eth:0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c`

Snapshot block: `25,553,863`

## Core liquid assets

| Asset | Balance | ETH value |
| --- | ---: | ---: |
| ETH | 15.560034716019634885 | 15.560034716019634885 |
| WETH | 22.578704054875355968 | 22.578704054875355968 |
| USDC | 26,684.644243 | 14.469220888539627916 |
| **Total** | | **52.607959659434618769** |

The USDC value is the output of an `eth_call` against the Uniswap V3 Quoter V2 for the full balance through the 0.05% USDC/WETH pool. It is a simulation, not a guaranteed minimum output. Refresh the quote and set an explicit slippage limit immediately before proposing the Safe swap.

For comparison, the timestamped CoinGecko spot prices were $1,843.39 per ETH and $0.999922 per USDC. They imply 14.474724741237093616 ETH for the USDC balance, 0.005503852697465700 ETH more than the simulated pool output.

## Additional assets excluded

- 0.12125 BLURPOOL: likely recoverable ETH held in Blur's pool, but excluded until its withdrawal path is verified and included in the Safe batch.
- 4.140100000000000002 XPUNK and 26.378348557245014497 xXPUNK: collection inventory associated with the DAO xPunks, not reward-pool liquidity.
- CryptoPunk #2321 and other NFTs: governed separately and excluded from liquid treasury math.
- Unsolicited and dust tokens: excluded.

If the BLURPOOL balance is confirmed redeemable 1:1, core liquidity increases to 52.729209659434618769 ETH.

## Known commitments

| Item | ETH |
| --- | ---: |
| Core liquid treasury | 52.607959659434618769 |
| XIP 24 first development milestone | -5.000000000000000000 |
| XIP 24 support-completion milestone | -5.000000000000000000 |
| **Available for XIP 25 allocation** | **42.607959659434618769** |

The 10 ETH XIP 24 development allocation includes the contract deployment costs. Deployment must not be deducted from the XIP 25 allocation a second time.

With the June display rounding reconciled through the supporting-cost remainder, that candidate allocation totals 44.5722 ETH and is currently short by 1.964240340565381231 ETH.

## Updated allocation estimate

Applying the proposal's 40% base / 30% participation split to the available amount while keeping grants fixed at 12 ETH gives:

| Bucket | ETH |
| --- | ---: |
| Base reward | 17.043183863773847508 |
| Participation reward | 12.782387897830385631 |
| Grants | 12.000000000000000000 |
| Supporting costs remainder | 0.782387897830385631 |
| **Total** | **42.607959659434618770** |

The one-wei difference between the computed allocation total and the treasury figure is decimal rounding. Ratify any XIP 25 costs charged to the supporting-costs bucket before fixing the final pool funding amounts.

## Reproduction notes

- ETH balance: `eth_getBalance` at block `25,553,863`.
- WETH and USDC balances: `balanceOf(Safe)` at block `25,553,863`.
- USDC conversion: Uniswap V3 Quoter V2 `quoteExactInputSingle`, USDC to WETH, fee tier 500, amount `26,684,644,243` base units.
- Safe balances were independently reconciled against the Safe Transaction Service.

