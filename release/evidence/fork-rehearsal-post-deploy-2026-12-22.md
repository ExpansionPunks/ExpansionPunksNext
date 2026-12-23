# Fork rehearsal summary (block 26684762)

Using the configured sweep Safe on a local fork.

| Step | What | Result | Gas used |
| --- | --- | --- | --- |
| 1.1 | Fork pre-flight: chain, legacy supply, factory, treasury Safe | PASS |  |
| 1.2 | Select real legacy holders, live at the fork block | PASS |  |
| 1.3 | Sweep Safe named by the release inputs | PASS |  |
| 2.1 | Record the published participation tree | PASS |  |
| 2.2 | check-merkle.mjs against the rehearsal inputs (and a 1-wei mismatch) | PASS |  |
| 3.1 | Dry run with no signer: prints the plan, sends nothing | PASS |  |
| 3.2 | Broadcast with a key that is not the deployer is refused | PASS |  |
| 3.3 | Front-run: an attacker creates two parts first (chunk 2 and the distributor) | PASS |  |
| 3.4 | Deploy as the impersonated deployer: front-run parts skipped, six sent | PASS |  |
| 3.5 | Rerun is a no-op | PASS |  |
| 3.6 | VerifyMainnet refuses while the Allowance Module is enabled | PASS |  |
| 3.7 | VerifyMainnet catches wrong code at a predicted address (anvil_setCode, reverted) | PASS |  |
| 3.8 | Treasury c1 + c2: remove the three delegates and disable the module (one MultiSend) | PASS |  |
| 3.9 | Check treasury funding and simulate any outstanding unwrap only for the stand-in | PASS |  |
| 3.10 | VerifyMainnet passes and prints the INIT-01 envelope | PASS |  |
| 3.11 | INIT-01 from a non-Safe account is refused | PASS | attacker initialize: 22382 |
| 3.12 | INIT-01 with the wrong amount (target - 1 wei, target + 1 wei) is refused through the Safe | PASS | exec value -1 wei: 68337<br>exec value +1 wei: 68337 |
| 3.13 | Seeded-storage token clone: same codehash; the distributor alone would accept it; the envelope does not | PASS | deploy seeded clone: 1506937 |
| 3.14 | INIT-01 through the treasury Safe: exact funding and distributor state | PASS | INIT-01 execTransaction: 141104 |
| 3.15 | INIT-01 a second time is refused, even with the Safe able to pay | PASS | second INIT-01 exec: 68258 |
| 3.16 | The seeded clone has no route to distributor ETH after INIT-01 | PASS | clone.migrate: 49247<br>clone.migrateBatch([]): 49468<br>direct onMigrate: 24156<br>removed retryRewards(): 21319 |
| 4.1 | Single-punk EOA migrates; base reward paid in the same transaction | PASS | migrate(1): 232686 |
| 4.2 | Batch of 26 (above the cap) reverts with BatchTooLarge and moves nothing | PASS | migrateBatch(26): 30907 |
| 4.3 | Multi-punk EOA migrates a batch of 25 (the cap) | PASS | migrateBatch(25): 2181779 |
| 4.4 | Contract-wallet holder: a real 2-of-2 Safe 1.3.0 migrates through execTransaction | PASS | Safe setApprovalForAll: 78965<br>Safe migrateBatch(3): 378066 |
| 4.5 | NFTX vault 255 (impersonated) migrates; it rejects ETH, so the reward goes to pending | PASS | vault migrate(1): 248622 |
| 4.6 | ETH-rejecting smart wallet (not impersonated): pending credit, then withdrawPending to another address | PASS | deploy RejectingWallet: 197070<br>wallet migrate(1): 225131<br>withdrawPending: 67442<br>second withdrawPending: 35574 |
| 4.7 | tokenURI renders for every migrated ID | PASS |  |
| 5.1 | Valid participation claim (single-punk EOA) | PASS | claimParticipation: 94403 |
| 5.2 | Double claim is refused | PASS | second claim: 42532 |
| 5.3 | Claim from a tree wallet that holds and migrated no punk is refused | PASS | claim without migration: 40327 |
| 5.4 | Claim with the wrong amount is refused | PASS | claim amount + 1: 45978 |
| 5.5 | participationPaid cap on the deployed bytecode (storage poke inside a reverted snapshot) | PASS |  |
| 5.6 | Contract wallet claims: the Safe holder claims participation through execTransaction | PASS | Safe claimParticipation: 112240 |
| 5.7 | Redirected claim: the multi-punk EOA claims to another address | PASS | claimParticipation(to): 104875 |
| 6.1 | Day 365: a late migration mints but pays nothing and earns no latch weight | PASS | late migrate(1): 183954 |
| 6.2 | After day 365: participation and withdrawPending are closed; the vault's pending stays in the pot | PASS | participation after day 365: 38137<br>withdrawPending after day 365: 29184<br>sweep before day 730: 30832 |
| 6.3 | Latch: pro-rata shares of the whole balance for year-1 migrators | PASS | claimLatch(1): 109289<br>claimLatch(25): 69057<br>Safe claimLatch: 103651<br>wallet claimLatch(to): 75868<br>second latch claim: 35929<br>late migrator latch claim: 33736 |
| 6.4 | Day 730 sweep sends the entire residue to the designated Safe | PASS | latch after day 730: 31540<br>sweep(attacker): 21609<br>sweep() by attacker: 50531<br>second sweep: 32969<br>ETH sent after the sweep: 25376 |
| 6.5 | The sweep Safe needs 2 signatures to move the swept ETH | PASS | 1-of-3 exec: 37909<br>2-of-3 exec: 85043 |
| 6.6 | Wei accounting from the distributor's own logs: payouts + sweep = fundingTarget | PASS |  |

## Notes

- 1.1: GOV-02 checked; USDC 0, CoW allowance live but nothing to move; treasury has enough native ETH
- 1.1: block 26684762 (2026-12-22T08:32:35.000Z), treasury nonce 88, ETH 45.16476706205265228 ETH, WETH 0.00003 ETH
- 1.1: deployer nonce 149, balance 0.595862583576144834 ETH; Allowance Module already removed
- 1.1: inputs release/mainnet-inputs.json, tree .context/data/rewards/output/merkle.json, configured sweep Safe
- 1.2: single EOA 0xcB25BF20256b54B3797128d49b6808439b61b0A3 id 17187; multi EOA 0xcEb75f403736446994A9323d0f78Bf47AD2888C9 (26 ids from 17463); late EOA 0xA4993A5C7ceCEAA9C8A7600f082b68B4AA5416f5 id 18051; tree wallet with no punk 0x63Ed10f17bE0695CD14CF457cB1CEC98731AB97A
- 1.2: Safe 1.3.0 holder 0xbc014FbA270583D2f06C79186afef07c989889fD (2-of-2) ids 10694,19716,11745; NFTX vault 255 0x1A84CB84603D045eFC7c09c03C4a179145094927 id 10912
- 1.3: sweep Safe 0xfc722228615A5ab06cBd390D5862305d0C93D9f9 1.5.0; owners act by approveHash, impersonated
- 2.1: root 0x725228d7ac8bd99618cdf86401dc7f7ced644391c158662dd49b586194c83f41, 3016 leaves, pool 12049430118615795684 wei
- 2.2: leaves 3016, root 0x725228d7ac8bd99618cdf86401dc7f7ced644391c158662dd49b586194c83f41, sum 12049430118615795684 wei | PASS: merkle.json matches the release inputs
- 3.1: all 8 parts already deployed at the fork block: post-deploy rehearsal against the mainnet contracts
- 3.1: distributor 0xce5D7f00eB7759C03973b785A9b46ca76B507885, token 0x49e629252049Df49E355C8Bc977c44186D9AF395, renderer 0x18d68e939bc89a4eE5Ab33008E830D6798E0C142
- 3.2: skipped: contracts already deployed
- 3.3: skipped: contracts already deployed
- 3.4: skipped: contracts already deployed
- 3.6: module already removed at the fork block; nothing to refuse
- 3.7: setCode models an impossible mainnet state; CREATE2 through the factory cannot place other code there
- 3.8: module already removed at the fork block
- 3.9: configured Safe rehearsal uses existing treasury ETH
- 3.10: safeTxHash 0x2e519992d65235f63069e95cc4ccc1957d6b3ba3aa6edc337beb5660f7f12952 at Safe nonce 88
- 3.13: clone 0x9d75e64387463a089933584df3f6053c5320fa3c: codehash equal, ownerOf(17187) forged; its Safe hash 0x27b5e790e6177ccd... differs from the verified 0x2e519992d65235f6...
- 3.14: Safe paid 28115336943436856596 wei; basePerPunk 1606590682482106 wei; start 1797928358
- 3.16: residual (documented by W1a): the clone still forges NFT ownership, so creation lineage stays part of verification
- 4.5: impersonation only: the live vault has no code path that calls migrate; its pending credit is left to forfeit at day 365
- 4.7: 31 IDs render; max tokenURI estimateGas 1875572
- 5.1: paid 33457275566716117 wei
- 5.5: participationPaid is slot 11; a tree that sums to participationTotal can never reach the cap, so the check needs a poke
- 6.3: latchPot 28002444968640005488 wei over 31 year-1 punks; the vault's 1-punk share is left unclaimed
- 6.4: swept 903304676407742115 wei to 0xfc722228615A5ab06cBd390D5862305d0C93D9f9; sweepAddress is a constructor immutable covered by the verified codehash
- 6.6: BaseRewardPaid             46591129791981074 wei
- 6.6: PendingWithdrawn            1606590682482106 wei
- 6.6: ParticipationClaimed       64694254322387928 wei
- 6.6: LatchClaimed            27099140292232263373 wei
- 6.6: Swept                     903304676407742115 wei
- 6.6: BaseRewardPending           3213181364964212 wei (credit only; not an outflow)
- 6.6: total out               28115336943436856596 wei = fundingTarget
