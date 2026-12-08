# Safe phase A — treasury consolidation

These transactions convert the DAO treasury to a single asset so the authoritative snapshot has
one number to measure. They are independent of every final pool figure and can execute now.

**They are not the funding transactions.** Nothing here sends ETH to the reward contract.

Funding and initialization is a single atomic Safe call that happens later, after the final
treasury snapshot and the deployment. It must execute **before** any grant or supporting-cost
custody transfer, because it requires the Safe to hold the exact funding value and nothing checks
that beforehand. It is INIT-01 in the [mainnet deployment runbook](mainnet-deployment-runbook.md).
Nothing in phase A depends on it.

Safe: `0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c`

**Live status (2026-11-06):** consolidation settled through nonce 86. The Safe is 3-of-10 with
no enabled module or guard. At block 26,357,918 it held `50.164767062052652280 ETH` and zero
WETH or USDC. One cleanup call remains: revoke the residual unlimited USDC allowance to the CoW
GPv2 Vault Relayer using `release/safe-batches/con-04-revoke-cow-usdc.json`.

## Pre-consolidation state

Read at block **26,357,806** on 2026-11-06:

| Asset | Balance | Notes |
| --- | ---: | --- |
| ETH | 15.682559969946305432 | `eth_getBalance` |
| WETH | 22.578974054875355968 | `balanceOf(Safe)` |
| USDC | 26,684.644243 | 6 decimals, base units `26684644243` |
| BLURPOOL | 0 | Withdrawn to ETH in the nonce-84 recovery batch |

The Safe also holds 46 legacy xPunks. Its XPUNK and xXPUNK balances and SwapRouter02 USDC
allowance are zero. The recovery transaction is
[`0x8fce6dc995cc53fb95653191fe58da053cda9e70986823f3d2bf5cc20fb631c1`](https://etherscan.io/tx/0x8fce6dc995cc53fb95653191fe58da053cda9e70986823f3d2bf5cc20fb631c1).

These are inventory reads, not an executable tally. Re-read them and obtain a fresh USDC quote
immediately before drafting CON-01/02. The quote examples later in this document are historical.

The actual conversion used CoW Protocol rather than the Uniswap route prepared below. The
executed transaction record and final amounts are in `docs/public/treasury-ledger.md` and
`docs/treasury-snapshot-final.md`. The remaining sections are retained as the original review
procedure, not as instructions for another swap.

Verify before doing anything else:

```powershell
$rpc = 'https://ethereum-rpc.publicnode.com'
$safe = '0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c'
cast block-number --rpc-url $rpc
cast balance $safe --rpc-url $rpc
cast call 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2 'balanceOf(address)(uint256)' $safe --rpc-url $rpc
cast call 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 'balanceOf(address)(uint256)' $safe --rpc-url $rpc
```

## Verified addresses

Every address below was checked to have runtime code and to identify itself correctly. Re-run
these checks before signing — do not trust this table on its own.

| Contract | Address | Identity check |
| --- | --- | --- |
| WETH9 | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | `symbol()` → `WETH`, `decimals()` → 18 |
| USDC | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` | `symbol()` → `USDC`, `decimals()` → 6 |
| Uniswap V3 QuoterV2 | `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` | returns a live quote for the USDC/WETH 0.05% pool |
| Uniswap SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | `WETH9()` → the canonical WETH address above |

```powershell
$rpc = 'https://ethereum-rpc.publicnode.com'
foreach ($a in @(
  '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  '0x61fFE014bA17989E743c5F6cB21bF9697530B21e',
  '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45')) {
  $code = cast code $a --rpc-url $rpc
  if ($code -eq '0x') { throw "No runtime code at $a" }
  "$a has $($code.Length) hex chars of runtime code"
}
cast call 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45 'WETH9()(address)' --rpc-url $rpc
```

The `WETH9()` check on the router matters more than it looks. It ties the router to the same WETH
contract the unwrap step targets, so a router substituted for a lookalike would have to also
match the WETH address you already verified. `SwapRouter02.factory()` additionally returns
`0x1F98431c8aD98523631AE4a59f267346ea31F984`, the canonical Uniswap V3 factory.

### Function selectors

Each selector below was confirmed present in the deployed runtime code. Check the calldata you are
about to sign begins with the right one.

| Selector | Function | Where |
| --- | --- | --- |
| `0x095ea7b3` | `approve(address,uint256)` | USDC implementation |
| `0x04e45aaf` | `exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))` | SwapRouter02 |
| `0x2e1a7d4d` | `withdraw(uint256)` | WETH9 |
| `0xc6a5026a` | `quoteExactInputSingle((address,address,uint256,uint24,uint160))` | QuoterV2 |

**If your swap calldata starts with `0x414bf389`, stop.** That is the *old* SwapRouter's
`exactInputSingle`, which carries a `deadline` field. It does not exist in SwapRouter02, and
building against it shifts every parameter after `amountIn`. The two routers are different
contracts: the deadline-bearing variant lives at `0xE592427A0AEce92De3Edee1F18E0157C05861564`.

USDC is a proxy. `symbol()` and `decimals()` answer through it, but the implementation currently
sits at `0x43506849D7C04F9138D1A2050bbF3A0c054402dd`, which is where the `approve` selector
resolves. That is expected, not a substitution.

## Order of operations

The order is load-bearing and easy to get backwards:

1. Approve USDC to the router — exact amount, one tranche at a time.
2. Swap USDC to WETH.
3. Repeat 1 and 2 per tranche until USDC is zero.
4. **Only then** unwrap the entire WETH balance.

Unwrapping first would leave the swap output sitting in WETH, and the snapshot would measure the
wrong thing. The swap produces WETH, not native ETH.

## A — Approve USDC to the router

| Field | Value |
| --- | --- |
| To | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` (USDC) |
| Function | `approve(address spender, uint256 amount)` |
| `spender` | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` (SwapRouter02) |
| `amount` | Exactly the tranche you are about to swap, in base units |
| Value | 0 |

Check the existing allowance first. A nonzero leftover from an old interaction is worth
understanding before you add to it:

```powershell
$rpc = 'https://ethereum-rpc.publicnode.com'
cast call 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 'allowance(address,address)(uint256)' `
  0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45 --rpc-url $rpc
```

Approve the exact tranche amount, never an unlimited allowance. The Safe is winding down and any
allowance that outlives it is a standing risk with no owner watching it.

## B — Swap USDC to WETH

**Re-quote immediately before you propose this transaction.** The quote below is a simulation
taken at a specific block. It is not a guaranteed minimum and it moves with the market.

```powershell
$rpc = 'https://ethereum-rpc.publicnode.com'
cast call 0x61fFE014bA17989E743c5F6cB21bF9697530B21e `
  'quoteExactInputSingle((address,address,uint256,uint24,uint160))(uint256,uint160,uint32,uint256)' `
  '(0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48,0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2,<TRANCHE_BASE_UNITS>,500,0)' `
  --rpc-url $rpc
```

The first returned value is `amountOut` in WETH wei.

At **block 25,697,352** the full balance quoted **13.931780224167158082 WETH** for 26,684.644243
USDC, crossing one initialized tick. Note this is two blocks after the balance reads above; the
pool moves between blocks, and at 25,697,350 the same input quoted 13.934012973337442013 WETH
across two ticks. Quote the block you actually quoted at.

That figure is **0.5374 ETH below** the 14.4692 ETH the 2026-07-17 snapshot assumed, so the
treasury is smaller than the July figures imply. Re-derive the pools from the post-swap snapshot,
never from July.

| Field | Value |
| --- | --- |
| To | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` (SwapRouter02) |
| Function | `exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))` |
| `tokenIn` | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` |
| `tokenOut` | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` |
| `fee` | `500` |
| `recipient` | `0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c` (the Safe) |
| `amountIn` | The approved tranche, base units |
| `amountOutMinimum` | Re-quoted output minus your agreed tolerance — see below |
| `sqrtPriceLimitX96` | `0` |
| Value | 0 |

Decode the router ABI yourself before signing rather than copying the tuple order from here.
SwapRouter02's `exactInputSingle` struct differs from the original SwapRouter's by dropping the
`deadline` field, and getting that wrong silently shifts every parameter.

**Slippage is a decision, not a number to copy.** Set `amountOutMinimum` to the re-quoted output
less a tolerance you have consciously chosen. A tight tolerance risks a revert on a normal price
move; a loose one is what an MEV sandwich extracts. Whatever you pick, write down the reasoning in
the release issue alongside the quote it was based on.

**On sizing.** Roughly 26,700 USDC through a single 0.05% pool is enough to move the price against
you. The quote above already crossed an initialized tick. Consider splitting into tranches,
approving only one at a time, and re-quoting before each. Compare the sum of tranche outputs to the
single-shot quote afterwards so the decision is measurable next time.

This transaction produces **WETH**, not native ETH. Step C converts it.

## C — Unwrap the full WETH balance

Run this only after every USDC tranche has settled and USDC is zero.

| Field | Value |
| --- | --- |
| To | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` (WETH9) |
| Function | `withdraw(uint256 wad)` |
| `wad` | The Safe's **full** WETH balance, read immediately before proposing |
| Value | 0 |

Read `wad` fresh rather than reusing the starting-state figure — it now includes the swap output:

```powershell
$rpc = 'https://ethereum-rpc.publicnode.com'
cast call 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2 'balanceOf(address)(uint256)' `
  0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c --rpc-url $rpc
```

Expected after execution: WETH balance zero, ETH balance increased by exactly `wad`.

**If you try to dry-run this with `cast call --trace`, it will revert with OutOfGas. That is a
simulation artifact, not a defect.** WETH9 pays out with `msg.sender.transfer(wad)`, which forwards
only the 2300-gas stipend. In a bare `eth_call` the Safe's storage and its singleton are cold, and
the cold-access charges alone exceed the stipend. Inside a real `execTransaction` both are already
warm and the callback completes with room to spare — measured at 1829 gas against the 2300
stipend on this Safe. Do not read a failed `cast call --trace` here as a reason to abandon the
unwrap.

## D — BLURPOOL complete

The full `0.12125 BLURPOOL` balance was withdrawn to ETH in the nonce-84 recovery batch on
2026-11-01. It is included in the Safe's native ETH balance and requires no further decision.

## Post-execution verification

```powershell
$rpc = 'https://ethereum-rpc.publicnode.com'
$safe = '0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c'
$weth = cast call 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2 'balanceOf(address)(uint256)' $safe --rpc-url $rpc
$usdc = cast call 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 'balanceOf(address)(uint256)' $safe --rpc-url $rpc
$allow = cast call 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 'allowance(address,address)(uint256)' `
  $safe 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45 --rpc-url $rpc
if ($weth -ne '0') { throw "WETH not fully unwrapped: $weth" }
if ($usdc -ne '0') { throw "USDC remains: $usdc" }
if ($allow -ne '0') { throw "Router allowance remains: $allow" }
"Consolidation complete. ETH balance: $(cast balance $safe --rpc-url $rpc)"
```

Record for the release issue: every transaction hash, the quote each swap was priced against, the
slippage tolerance chosen, and the realised output versus the quote.

## What happens next

The authoritative treasury snapshot is a **separate step** taken after all of this settles. It is
the input to every pool figure, the Merkle regeneration, and the funding target. Nothing derived
from the July snapshot or from the quotes in this document is authority.

That snapshot is [`treasury-snapshot-final.md`](treasury-snapshot-final.md). The executed transactions are in the [treasury ledger](public/treasury-ledger.md).
