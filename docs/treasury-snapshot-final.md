# Final treasury snapshot — 2026-11-06

This is SNAP-01, the authoritative post-consolidation treasury snapshot for XIP 24 and XIP 25.
All contract inputs use the integer wei values below, not rounded display values.

## Pinned chain state

| Field | Value |
| --- | --- |
| Treasury Safe | `0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c` |
| Ethereum block | `26,357,918` |
| Block hash | `0xc9dfac1f17d258008cb963b44ad079238681bb7e085b9ff4aac9914293f9386d` |
| Timestamp | `2026-11-06T19:31:35Z` |
| Final unwrap transaction | `0xf9dda84b899cf41ae119ae8d64952751ce81b640f4531c65d4bfefeec1427f1d` |
| Safe transaction hash | `0x6037c5518dd32410bd93b150ffc5b20bad997f0c267f87715c5a3bfce4d4f134` |
| Safe nonce used | `86` |

## Balances at the pinned block

| Asset | Base units | Display amount |
| --- | ---: | ---: |
| Native ETH | `50164767062052652280` | `50.164767062052652280 ETH` |
| WETH | `0` | `0 WETH` |
| USDC | `0` | `0 USDC` |
| BLURPOOL | `0` | `0 BLURPOOL` |
| XPUNK | `0` | `0 XPUNK` |
| xXPUNK | `0` | `0 xXPUNK` |

The Safe also holds 46 legacy xPunks and CryptoPunk #2321. Those NFTs are governed by their
separate raffle and stewardship commitments and are not assigned an ETH value in this tally.
Unsolicited spam tokens are excluded.

## Final allocation

The two XIP 24 development milestones reserve exactly `10 ETH`. The remaining XIP 25 tally is:

`50.164767062052652280 ETH - 10 ETH = 40.164767062052652280 ETH`

The approved calculation keeps base and participation at 40% and 30%, fixes grants at 12 ETH,
and assigns the exact remainder to supporting costs:

| Bucket | Wei | ETH |
| --- | ---: | ---: |
| XIP 24 milestones | `10000000000000000000` | `10.000000000000000000` |
| Base rewards | `16065906824821060912` | `16.065906824821060912` |
| Participation rewards | `12049430118615795684` | `12.049430118615795684` |
| Grants | `12000000000000000000` | `12.000000000000000000` |
| Supporting costs | `49430118615795684` | `0.049430118615795684` |
| **Total** | **`50164767062052652280`** | **`50.164767062052652280`** |

For 10,000 reward units:

- `basePerPunk = 1606590682482106 wei` (`0.001606590682482106 ETH`)
- base division remainder: `912 wei`, retained by the distributor and ultimately included in
  the remaining-reward flow
- day-zero distributor funding target: `28115336943436856596 wei`
  (`28.115336943436856596 ETH`)

The participation allocations and Merkle root were regenerated so their exact sum is
`12049430118615795684 wei` (root `0x7252…3f41`, 3,016 recipients). See the
[reward evidence](rewards/README.md).

## Remaining allowance cleanup

The CoW swap set an unlimited USDC allowance to the GPv2 Vault Relayer
`0xC92E8bdf79f0507f65a392b0ab4667716BFE0110`. At the pinned block the remaining allowance is:

`115792089237316195423570985008687907853269984665640564039457584007886444995692`

USDC is zero, so this allowance cannot change the pinned tally. It must nevertheless be revoked
before REL-01. The prepared CON-04 transaction calls `USDC.approve(relayer, 0)`.

## Independent reads

Anyone can reproduce the snapshot at block `26357918` with an archival Ethereum RPC:

```powershell
$rpc = '<archive RPC>'
$safe = '0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c'
cast balance $safe --block 26357918 --rpc-url $rpc
cast call 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2 `
  'balanceOf(address)(uint256)' $safe --block 26357918 --rpc-url $rpc
cast call 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 `
  'balanceOf(address)(uint256)' $safe --block 26357918 --rpc-url $rpc
```
