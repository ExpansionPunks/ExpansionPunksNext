# Public transaction checklist

This is the public sequence for consolidating the ExpansionDAO treasury, deploying the new onchain ExpansionPunks contracts, funding rewards, launching migration, and completing the XIP 24 and XIP 25 commitments.

It is a transparency record, not signing authority. For INIT-01, each signer runs `script/VerifyMainnet.s.sol` on their own RPC, compares the Safe app's `safeTxHash` with the hash it prints, and stops on any mismatch. For every other Safe transaction, signers decode the live transaction against the values here.

## Current status

Checked on **December 24, 2026**:

- Treasury Safe: `0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c`
- Safe state: **3-of-10**, next nonce `89`, with no enabled module or guard, holding `17.049430119615795684 ETH` and 46 legacy xPunks
- The owner update executed successfully on October 3, 2026:
  [`0x9141fc5cf6b25e0c139f6132dd595cf0d2b752306853b85860c5ee5c04bb8731`](https://etherscan.io/tx/0x9141fc5cf6b25e0c139f6132dd595cf0d2b752306853b85860c5ee5c04bb8731)
- The old nonce-82 drafts are obsolete. They include an old 5 ETH development-payment draft and must not be reused.
- GOV-02 executed at nonce `83`, disabling the Allowance Module. The Safe now has no enabled modules.
- NFT-01 recovery executed at nonce `84` in [`0x8fce6dc995cc53fb95653191fe58da053cda9e70986823f3d2bf5cc20fb631c1`](https://etherscan.io/tx/0x8fce6dc995cc53fb95653191fe58da053cda9e70986823f3d2bf5cc20fb631c1). It withdrew the BLURPOOL balance, redeemed the full NFTX position into 40 xPunks, and sold the small XPUNK remainder. The Safe now holds 46 legacy xPunks.
- CON-01/02 executed at nonce `85`, converting all `26,684.644243 USDC` through CoW Protocol into `11.903233037230990880 WETH`.
- CON-03 executed at nonce `86`, unwrapping all `34.482207092106346848 WETH`.
- SNAP-01 is pinned at block `26,357,918`: `50.164767062052652280 ETH`, zero USDC and WETH, and a final post-XIP-24 distributable tally of `40.164767062052652280 ETH`.
- CON-04 was skipped. The Safe holds no USDC and will not hold USDC again, and the CoW relayer can only move tokens against an order the Safe itself signs, so the residual allowance exposes nothing.
- All eight contracts were deployed on December 21, 2026 and verified with Exact Match. Addresses and transactions are in the [deployment record](../mainnet-deployment-record.md).
- PAY-01 executed at nonce `87` on December 22, 2026 in [`0x12882220fca1c37e98a0f71329db104ad7b5243a093d9a14eb1e517dbf322550`](https://etherscan.io/tx/0x12882220fca1c37e98a0f71329db104ad7b5243a093d9a14eb1e517dbf322550): 5 ETH to floar.eth.
- INIT-01 executed at nonce `88` on December 24, 2026 at 21:04:35 UTC in [`0xf1e7080426e0d96618b40938306069f6619283385caf85597fdb35a8d14a53ee`](https://etherscan.io/tx/0xf1e7080426e0d96618b40938306069f6619283385caf85597fdb35a8d14a53ee), funding the RewardsDistributor with `28.115336943436856596 ETH` and opening migration.
- TEST-01: the first migration, #19734, succeeded in [`0x385d03540435cb9769dc1b52db474a92946c90a231a12fa3a6183295a3d4ea65`](https://etherscan.io/tx/0x385d03540435cb9769dc1b52db474a92946c90a231a12fa3a6183295a3d4ea65). A participation claim is still to be tested.

## The sequence at a glance

| Order | ID | Transaction or gate | Submitted by | Status |
| ---: | --- | --- | --- | --- |
| 0 | GOV-01 | Restore workable Safe ownership and threshold | Safe | Complete |
| 1 | GOV-02 | Remove the Allowance Module delegates and disable the module | Safe | Complete |
| 2 | CON-01/02 | Approve and swap USDC to WETH | Safe | Complete |
| 3 | CON-03 | Unwrap the full WETH balance to ETH | Safe | Complete |
| 3a | CON-04 | Revoke the residual CoW USDC allowance | Safe | Skipped (no USDC held) |
| 4 | SNAP-01 | Pin the final ETH balance and derive every bucket | Public evidence | Complete |
| 5 | REL-01 | Freeze the Merkle tree, the sweep Safe, and `release/mainnet-inputs.json` | Public evidence | Complete |
| 6 | PAY-01 | First 5 ETH XIP 24 milestone | Safe | Complete (nonce 87) |
| 7 | DEP-01..08 | Deploy all eight contracts through the CREATE2 factory | Deployer `0x930b…76a6` | Complete (December 21, 2026) |
| 8 | VER-01 | Etherscan Exact Match and the public verifier, 72-hour window | Anyone | Complete (window closed 2026-12-24 20:46 UTC) |
| 9 | INIT-01 | Fund RewardsDistributor and open migration atomically | Safe | Complete (nonce 88) |
| 10 | TEST-01 | Controlled migration and reward smoke test | Test holder | Migration and base reward done; participation claim open |
| 11 | CUST-01/02 | Fund grant and supporting-cost custody | Safe | After INIT-01 |
| 12 | NFT-01.. | Recover DAO xPunks from NFTX; later move prizes into raffle custody | Safe | Recovery complete; custody open |
| 13 | PAY-02 | Second 5 ETH XIP 24 milestone | Safe | Four weeks after launch |
| 14 | CP-01 | Transfer CryptoPunk #2321 to the stewardship vault | Safe | At DAO shutdown |
| 15 | DAO-01 | Final Safe custody and shutdown transaction | Safe | After every asset is assigned |
| 16 | RAF-01..03 | Three monthly raffle distributions | Raffle custody | Months 1-3 after shutdown |
| 17 | GRANT-01..12 | Monthly grant payments | Grant custody | Months 1-12 after shutdown |
| 18 | RWD-01 | Remaining-reward claims open automatically | Eligible migrators | At day 365 |
| 19 | RWD-02 | Terminal reward residue becomes sweepable | Anyone | At day 730 |

## Phase A: treasury consolidation

### GOV-02: remove the Allowance Module

The Safe has had the Allowance Module `0xCFbFaC74C26F8647cBDb8c5caf80BB5b32E43134` enabled since March 2022. Owner `0xFd96bC289b6E74A8B496d09b4C3c8fD3A76ee2e4` still holds an unspent delegate allowance of 27 xXPUNK and 32 XPUNK, which that one key can spend without the 3-of-10 threshold. `VerifyMainnet` refuses INIT-01 while the Safe has any module or guard.

Send one multiSend, with the calls in this order:

| Step | To | Function | Arguments |
| ---: | --- | --- | --- |
| 1 | Allowance Module | `removeDelegate(address,bool)`, selector `0xdd43a79f` | `0xFd96bC289b6E74A8B496d09b4C3c8fD3A76ee2e4`, `true` |
| 2 | Allowance Module | `removeDelegate(address,bool)` | `0xc9B6dE4810585ee3f4280A38365A306F8E8957A6`, `true` |
| 3 | Allowance Module | `removeDelegate(address,bool)` | `0xf815F301D2cA77FEDbdd424DfBCa55B07f424690`, `true` |
| 4 | The treasury Safe | `disableModule(address,address)`, selector `0xe009cfde` | `0x0000000000000000000000000000000000000001`, `0xCFbFaC74C26F8647cBDb8c5caf80BB5b32E43134` |

`node scripts/release/prepare-gov-02.mjs` checks the live Safe state, simulates the four calls as the Safe, and writes them as a Transaction Builder file to import in Safe{Wallet}. It prints the expected safeTxHash for the current nonce; each signer compares it with the hash their wallet shows.

Execute it before any NFTX unstake in NFT-01, because the delegate allowance covers most of that position. Completion proof: `getModulesPaginated(0x0000000000000000000000000000000000000001, 10)` on the Safe returns an empty list.

**Completed October 27, 2026.** Safe transaction `0xbf9471b5450a5a82c82430e822d0fe4e121c11332248c2ca6bcd9a74e71bf2cc`, Ethereum transaction [`0xf41c8b84ec295aa150570e3ec91eb3294b992c060ae6124695d88a1cc0aa5d39`](https://etherscan.io/tx/0xf41c8b84ec295aa150570e3ec91eb3294b992c060ae6124695d88a1cc0aa5d39), nonce `83`. A November 6 read confirms that the Safe has no enabled module or guard.

### CON-01 — exact USDC approval

Repeat once per agreed swap tranche.

| Field | Required value |
| --- | --- |
| To | USDC, `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` |
| Function | `approve(address,uint256)` |
| Selector | `0x095ea7b3` |
| Spender | SwapRouter02, `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` |
| Amount | Exact next tranche only; never unlimited |
| ETH value | `0` |

Publish the Safe transaction hash, tranche size, and allowance before and after execution. If quorum is lost after approval, reset the allowance to zero rather than leaving it live.

### CON-02 — swap USDC to WETH

Repeat immediately after each CON-01.

| Field | Required value |
| --- | --- |
| To | SwapRouter02, `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` |
| Function | `exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))` |
| Selector | `0x04e45aaf` |
| Token in | USDC |
| Token out | WETH |
| Fee tier | `500` |
| Recipient | The treasury Safe |
| Amount in | The approved tranche |
| Minimum out | Fresh quote less the publicly recorded tolerance |
| Price limit | `0` |
| ETH value | `0` |

Before proposing, publish the quote block, quote, tolerance, and expected minimum output. After execution, publish the realized WETH output. If calldata begins with `0x414bf389`, stop: that is the wrong router interface.

### CON-03 — unwrap all WETH

Execute only after USDC is zero and every swap has settled.

| Field | Required value |
| --- | --- |
| To | WETH9, `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` |
| Function | `withdraw(uint256)` |
| Selector | `0x2e1a7d4d` |
| Amount | The Safe's full live WETH balance |
| ETH value | `0` |

Completion proof: USDC `0`, WETH `0`, router allowance `0`, and a pinned native-ETH balance. The BLURPOOL balance was already withdrawn to ETH and is included.

**Completed November 6, 2026.** CON-01/02 executed through CoW Protocol at nonce `85` in
[`0xfb9a0c32162184d27de730529b2aecf162c56f78fc6ac12e24990fb383276971`](https://etherscan.io/tx/0xfb9a0c32162184d27de730529b2aecf162c56f78fc6ac12e24990fb383276971).
CON-03 executed at nonce `86` in
[`0xf9dda84b899cf41ae119ae8d64952751ce81b640f4531c65d4bfefeec1427f1d`](https://etherscan.io/tx/0xf9dda84b899cf41ae119ae8d64952751ce81b640f4531c65d4bfefeec1427f1d).

### CON-04 — revoke the CoW USDC allowance

The CoW order used an unlimited approval to the GPv2 Vault Relayer. Import
`release/safe-batches/con-04-revoke-cow-usdc.json` and verify that it contains exactly one call:

| Field | Required value |
| --- | --- |
| To | USDC, `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` |
| Function | `approve(address,uint256)` |
| Spender | GPv2 Vault Relayer, `0xC92E8bdf79f0507f65a392b0ab4667716BFE0110` |
| Amount | `0` |
| ETH value | `0` |

Completion proof: the Safe's USDC allowance to the relayer is zero.

## Phase B: freeze the release

These are gates, not transactions.

### SNAP-01 — authoritative post-consolidation snapshot

**Complete.** The authoritative figures and reproducible reads are in
[`docs/treasury-snapshot-final.md`](../treasury-snapshot-final.md). The public transaction history
is in [`docs/public/treasury-ledger.md`](treasury-ledger.md).

From one pinned block:

1. Record the Safe's final native ETH balance.
2. Reserve both 5 ETH XIP 24 milestones.
3. Calculate the distributable tally in wei.
4. Apply the approved bucket rule: base 40%, participation 30%, grants under the ratified final branch, and supporting costs as the exact remainder.
5. Reconcile every wei. No display rounding enters contract inputs.

### REL-01 — immutable inputs and public evidence

Before any deployment:

- regenerate participation allocations, proofs, Merkle root, and reward manifest for the exact participation pool;
- verify the [selected 2-of-4 sweep Safe](https://etherscan.io/address/0xfc722228615A5ab06cBd390D5862305d0C93D9f9). Verified: 2-of-4, `SafeToL2Setup`, reviewed nonce 1.
- confirm the salt preimage, Merkle root, participation total, funding target and the Safe's original owner order, threshold, factory salt, creation and test transactions in `release/mainnet-inputs.json` against the [runbook](../mainnet-deployment-runbook.md).
- run `node scripts/release/check-merkle.mjs`, which rebuilds the root from the published leaves, checks that they sum to `participationTotalWei`, and verifies every proof;
- run the signerless dry run, `forge script script/DeployMainnet.s.sol --rpc-url <your RPC>`, and publish the eight addresses, the expected runtime codehashes, and the INIT-01 calldata it prints;
- publish the final transaction table with the exact amounts replacing `FINAL SNAPSHOT`.

Every address is a function of the source and the inputs file. Changing either one moves the affected addresses, so the release must be re-tagged and the dry run re-published.

### PAY-01 — first XIP 24 milestone

[XIP 24 on Snapshot](https://snapshot.box/#/s:expansiondao.eth/proposal/0xa9c1feaca3f1b313e599a477bfba53211316e5f890de4c6c14ae782d8a82f782) places the first 5 ETH payment after development completes and before mainnet deployment. Publishing the information site alone does not establish completion. Record the completed deliverables and outstanding reviews. The two installments together account for the 10 ETH reserved at SNAP-01, including the 4 ETH gas budget and 6 ETH compensation. Do not deduct either installment from the reward calculation again.

Confirm the approved recipient address with the signers. Check the live treasury nonce and pending transactions, including any earlier draft for the same nonce. Prepare a fresh, separate 5 ETH transaction and publish the execution hash. Never reuse the nonce-82 draft or bundle payment with INIT-01.

## Phase C: deploy empty contracts

These transactions are paid by the deployer `0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6` under the XIP 24 development budget. Treasury ETH does not leave the Safe.

### DEP-01 through DEP-08 — the eight contracts

One command, `script/DeployMainnet.s.sol`, sends one call per contract to the canonical CREATE2 factory `0x4e59b44847b379578588920cA78FbF26c0B4956C`, in this order:

1. descriptor data pointer 0;
2. descriptor data pointer 1;
3. descriptor data pointer 2;
4. `PackedDescriptorV2`;
5. art data pointer;
6. `RendererV2`;
7. `RewardsDistributor`;
8. `ExpansionPunksOnchainV2`.

Every address is fixed in advance by the source code and the public `release/mainnet-inputs.json`, so the addresses and the INIT-01 calldata are published before the first transaction. An address that already holds the expected code is skipped, which makes a front-run or a resumed run harmless. Measured on a mainnet fork, the eight transactions use 19,830,733 gas in total and at most 5.29M each.

Publish all transaction hashes. Do not send ETH to any of the contracts.

### VER-01 — public verification window

- Etherscan shows **Exact Match** for `PackedDescriptorV2`, `RendererV2`, `RewardsDistributor` and `ExpansionPunksOnchainV2`. "Similar Match" is a failure.
- `forge script script/VerifyMainnet.s.sol --rpc-url <your RPC>` passes for several independent people, each on their own RPC. It recomputes every address, compares every codehash with a local compile, reads every constructor value and the wiring, checks both Safes, and executes INIT-01 on a local fork.
- At least 72 hours pass between publishing the verification and collecting INIT-01 signatures.
- The treasury Safe has no module and no guard. The Allowance Module must be removed first.

## Phase D: the one launch-critical Safe transaction

### INIT-01 — fund and initialize rewards

This is the only Safe transaction required to activate the immutable migration system.

| Field | Required value |
| --- | --- |
| To | `RewardsDistributor` at its published CREATE2 address |
| Function | `initialize(address token, bytes32 tokenCodehash)` |
| Token | `ExpansionPunksOnchainV2` at its published CREATE2 address |
| Token codehash | As printed by `VerifyMainnet` |
| ETH value | 28,115,336,943,436,856,596 wei (28.115336943436856596 ETH) |
| safeTxHash at nonce 88 | `0x2e519992d65235f63069e95cc4ccc1957d6b3ba3aa6edc337beb5660f7f12952` (executed 2026-12-24) |
| Safe operation | `CALL`, with zero safeTxGas, baseGas, gasPrice, gasToken and refundReceiver |

Each signer runs `VerifyMainnet` themselves and confirms that the Safe app's `safeTxHash` equals the hash it printed. Decoding the calldata is not enough, because the Merkle root, totals and sweep receiver are distributor constructor values, not calldata. INIT-01 must not be bundled with grants, payments, custody moves, owner changes or NFT transfers. A revert leaves all ETH in the Safe.

After execution, publish the Safe transaction hash and pinned reads for the distributor balance, token address, token codehash, start timestamp, base reward per punk, Merkle root, participation total, and terminal receiver.

## Phase E: launch and treasury completion

### TEST-01 — controlled public-path test

INIT-01 has already opened migration onchain. Switch the production site to mainnet stage right away, without announcing it, and migrate one controlled legacy punk through it. Confirm the same ID is minted, the legacy token moves to the dead address, the base reward arrives, the artwork resolves and the wallet inventory refreshes. Test participation with an eligible address. Post the announcement only after these checks pass.

### CUST-01 — grant custody

Transfer the final approved grant amount to the published grant-custody address only after INIT-01. Publish the custody policy and monthly ledger before the transfer.

### CUST-02 — supporting-cost custody

After known execution costs are recorded, transfer the exact supporting-cost remainder to its published custody address. Reconcile it against the final tally.

### NFT-01 and later — prepare raffle inventory

Unstake the DAO's xXPUNK position, redeem XPUNK for the committed raffle NFTs, and move the exact prize inventory into published raffle custody. Each call and token ID must be recorded. Do not announce a draw until the NFTs are actually held in raffle custody.

The unstake and redeem are done. Safe transaction `0xe8659724ce54b2c14d130e1b072a9e6ca3da62ee3068e45e5484d79fa7e6f226` (nonce 84, tx [`0x8fce6dc9…31c1`](https://etherscan.io/tx/0x8fce6dc995cc53fb95653191fe58da053cda9e70986823f3d2bf5cc20fb631c1), block `26,322,089`, built by `node scripts/release/prepare-b1-nftx-batch.mjs`) ran five calls as one multiSend:

1. Blur Pool `withdraw(0.12125 ETH)`.
2. NFTX InventoryStaking `withdraw(255, 26.378348557245014497)`, all xXPUNK, which returned 37.669845227166727767 XPUNK.
3. Vault 255 `redeem(40, [])`, a random redemption at the 2% fee, to the Safe.
4. and 5. Approve and sell the 1.009945227166727769 XPUNK left over on SushiSwap V2.

The Safe's ETH rose by exactly `0.122406208976670547`. The 40 redeemed punks are 13417, 12771, 15730, 10719, 17229, 18024, 16913, 10518, 17604, 17579, 18158, 10969, 13226, 16515, 12631, 17064, 13562, 18197, 14789, 16447, 12098, 15884, 11179, 11457, 13227, 13098, 19548, 19402, 11829, 18704, 12371, 11123, 15521, 19202, 13831, 10646, 18312, 12049, 16995 and 10931. With the five reserves and 18284, the Safe holds 46 punks. Moving the prize inventory into raffle custody is still open.

## Phase F: four-week shutdown

### PAY-02 — second XIP 24 milestone

Send exactly `5 ETH` to the approved XIP 24 recipient after the four-week hands-on support period is complete.

### CP-01 — CryptoPunk #2321 stewardship

Transfer CryptoPunk #2321 to the published dedicated stewardship vault after the signed three-year pledge, custody address, recovery plan, and delegation policy are public.

### DAO-01 — Safe shutdown

Execute only after rewards, grant custody, supporting costs, raffle inventory, CryptoPunk stewardship, both development milestones, and any retained liabilities are accounted for. Publish the resulting owner, threshold, custody, and monitoring arrangement. Never combine this transaction with INIT-01.

## Scheduled public transactions after shutdown

### RAF-01 through RAF-03

Distribute all 46 DAO-owned xPunks over three monthly draws (16, 15 and 15) using the published eligibility snapshot, randomness proof, deterministic selection script, winner list, and token pairing.

### GRANT-01 through GRANT-12

Publish each month's opening balance, decisions, awards, rollover, and payment hashes. Unused grant funds follow the separately approved month-12 closeout procedure.

### RWD-01 — day 365

The base and participation window closes automatically exactly `365 days` after INIT-01. No Safe transaction is required. First-year migrators may claim their pro-rata share of the remaining reward balance until day 730.

### RWD-02 — day 730

At exactly `730 days` after INIT-01, remaining reward residue becomes permissionlessly sweepable to the immutable terminal receiver. Any wallet may submit the call; the destination cannot be changed.

## Public record for every transaction

For each completed ID above, publish:

- transaction hash, Safe transaction hash when applicable, nonce, block, and timestamp;
- proposer, executor, destination, ETH value, function, decoded parameters, and operation type;
- approvals collected and the applicable threshold;
- pre-execution simulation result and independent decoder/reviewer;
- expected state change and pinned post-execution reads;
- links to source verification, manifests, ledgers, or draw evidence;
- any variance from the expected result and how it was resolved.

The canonical technical procedure remains the [mainnet deployment runbook](../mainnet-deployment-runbook.md). The [reward accounting](reward-accounting.md), [migration guide](migration-guide.md), and [known limitations](known-limitations.md) explain the public consequences in more detail.
