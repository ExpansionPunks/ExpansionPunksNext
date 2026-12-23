# Mainnet V2 deployment runbook

This is the operator and signer procedure for the Expansion Punks V2 release on Ethereum mainnet. It has three phases. floar deploys eight contracts from the historical deployer. Anyone verifies them in public. Only then does the treasury Safe fund the reward distributor and open migration, in one transaction called INIT-01.

Deployment moves no treasury ETH. INIT-01 is the only value-bearing step, and the public verification before it is what protects the funds.

## Trust model, stated plainly

- The deployer is `0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6`, the wallet that deployed the original collection. The deploy script can only broadcast from this account; forge refuses to send with any other key.
- The treasury Safe `0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c` is 3-of-10. **floar controls 3 of the 10 owner keys** (attribution pending floar's written confirmation, see D14): the deployer `0x930b…76a6`, the `fu` wallet `0x277a…0e2F` and `0x6D8d…0012`. That equals the threshold. Without a signing rule, one person could execute INIT-01 alone, or any other treasury transaction. The recommended rule: floar's keys give at most one INIT-01 signature, and at least two signatures come from other owners who personally ran the verification in section 5. This is a social rule, not an onchain one. Removing two of floar's keys or raising the threshold would enforce it.
- The deployer key is also a treasury owner. Keep it on a hardware wallet.
- The selected terminal sweep receiver is [0xfc722228615A5ab06cBd390D5862305d0C93D9f9](https://etherscan.io/address/0xfc722228615A5ab06cBd390D5862305d0C93D9f9), a 2-of-4 Safe. The distributor fixes the destination at deployment. Publish who controls the keys and how the day-730 residue will be used.
- No contract has an owner, an admin, or an upgrade path.

## What is fixed in code and what is public input

Hardcoded in `script/lib/MainnetRelease.sol`:

- chain ID 1, the legacy collection `0x0D0167A823C6619D430B1a96aD85B888bcF97C37`, the treasury Safe as distributor initializer, the deployer;
- the CREATE2 factory `0x4e59b44847b379578588920cA78FbF26c0B4956C` and its runtime codehash;
- the expected treasury owners and threshold;
- the canonical Safe proxy runtimes and singletons (1.3.0, 1.4.1, 1.5.0) a sweep Safe may use.

Public input in `release/mainnet-inputs.json`:

| Field | Meaning |
| --- | --- |
| `saltPreimage` | `keccak256` of this string is the CREATE2 salt for all eight parts |
| `merkleRoot` | Participation tree root |
| `participationTotalWei` | Sum of the tree's leaves |
| `fundingTargetWei` | INIT-01 value: participation plus the base pool |
| `sweepSafe.address`, `.owners`, `.threshold` | Selected Safe, owners in original setup order, signing threshold |
| `sweepSafe.creationTx`, `.creationBlock`, `.testTx`, `.testBlock` | Ethereum evidence for the factory setup and test transfer |
| `sweepSafe.saltNonce` | Decimal string from the factory creation call, independent of the Safe transaction nonce |
| `sweepSafe.chainSpecific` | Set to `true` for `createChainSpecificProxyWithNonce`. Omit or set to `false` for `createProxyWithNonce` |
| `sweepSafe.setupToL2` | `true` when the Safe wallet created the Safe through Safe 1.5.0's `SafeToL2Setup` helper (its default). The check then rebuilds `setupToL2(<1.5.0 L2 singleton>)` against the pinned helper code. That call does nothing on mainnet. Any other setup call is refused |
| `sweepSafe.paymentReceiver` | setup()'s payment receiver. The Safe wallet passes its referral marker `0x5afe7a11e7…`. It is inert because the payment is always zero |
| `sweepSafe.nonce` | The Safe nonce whose executed transactions were reviewed by hand. A Safe that executes anything further fails the check until the new transaction is reviewed and this value is raised |

**Sweep Safe reviewed and accepted (2026-12-21).** The selected Safe was [created at block 26,678,704](https://etherscan.io/tx/0xc56dcedda7e79c1bd342ab272d37dfadbeeb5d7840dff5f1e2a9e29078716dc2) by the Safe 1.5.0 factory, through the `SafeToL2Setup` helper with zero payment. Its only executed transaction, at Safe nonce 0, was a [plain 0.001 ETH test transfer](https://etherscan.io/tx/0x5219537e28bb01c42c0508c9a1933b6100139b4794f7016857794cd829b69bdf) (operation 0, no data) to an owner. The inputs record that setup (`setupToL2`, `paymentReceiver`) and the reviewed nonce 1. `MainnetRelease.requireSweepSafe` rebuilds the creation from them, checks the current owners, threshold, modules and guards, and requires nonce 1. A mainnet dry run of `DeployMainnet.s.sol` passes.

## The eight parts

Each part is created by the canonical factory from `salt || initcode`. Its address is therefore a pure function of the compiled source and public constructor values, and code at that address can only be that exact creation. A counterfeit with byte-identical runtime but seeded storage cannot sit at the canonical address. The verifier derives the addresses itself and never accepts one from anyone.

| # | Part | Constructor values |
| --- | --- | --- |
| 1-3 | Descriptor SSTORE2 chunks 0-2 | payload bytes from `deployment-data/v2/` |
| 4 | `PackedDescriptorV2` | chunk 0, 1, 2 |
| 5 | Art SSTORE2 pointer | `deployment-data/v2/direct_art.bin` |
| 6 | `RendererV2` | art pointer, descriptor |
| 7 | `RewardsDistributor` | root, participation total, sweep Safe, funding target, treasury Safe, 1, legacy |
| 8 | `ExpansionPunksOnchainV2` | renderer, legacy, distributor, distributor runtime codehash |

`basePerPunk = (fundingTarget - participationTotal) / 10,000`.

Measured on an anvil fork of mainnet at block 26,250,000 (`scripts/release/rehearse-mainnet-fork.sh`):

| Part | gasUsed |
| --- | ---: |
| chunk 0 | 5,289,002 |
| chunk 1 | 5,290,802 |
| chunk 2 | 234,875 |
| PackedDescriptorV2 | 735,947 |
| art pointer | 3,463,961 |
| RendererV2 | 1,951,134 |
| RewardsDistributor | 1,476,687 (varies slightly with the sweep Safe address) |
| ExpansionPunksOnchainV2 | 1,388,325 |
| **Total** | **19,830,733** |

The largest transaction is about a third of the EIP-7825 cap of 16,777,216 gas. At 1 gwei the deploy costs about 0.02 ETH, and at 10 gwei about 0.2 ETH. The deployer held 0.6039 ETH on 2026-08-06.

## 1. Preconditions

All of these must hold before anyone fills in the inputs file.

1. **Legacy supply** reads `totalSupply() = 10000`, `numTokens() = 10000` and `getReservedLeft() = 0`. This has held since the reserve mint `0x039d37a8793f795cf20efba8224ae1709ddded5d6ea550e63e46d9e67548a8f6` (IDs 10033, 13192, 14087, 17503, 19848, minted to the treasury Safe). Both scripts re-check it.
2. **Treasury consolidation and the authoritative snapshot** are done, and the funding target, participation pool and Merkle tree derive from that snapshot.
3. **The Allowance Module is removed from the treasury Safe.** Module `0xCFbFaC74C26F8647cBDb8c5caf80BB5b32E43134`, enabled since 2022 with a live delegate allowance, was disabled at Safe nonce 83 (GOV-02 in the [treasury ledger](public/treasury-ledger.md)). Re-check before INIT-01. The verifier refuses INIT-01 while any module or guard is set.
4. **CON-04 is complete.** Check [the revocation record](public/transaction-checklist.md#con-04--revoke-the-cow-usdc-allowance) and confirm the following read returns zero. This allowance is separate from the Safe module removed in GOV-02.

```bash
cast call 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 'allowance(address,address)(uint256)' \
  0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c 0xc92e8bdf79f0507f65a392b0ab4667716bfe0110 --rpc-url "$MAINNET_RPC_URL"
```

5. **The sweep Safe passes verification.** The selected Safe needs an explicit review of its 2-of-4 policy, original setup and first transaction. Verify these against a mainnet fork before freezing inputs. The following three-owner tooling is for the original policy only.

   Some wallet creation flows use a setup helper even when the resulting Safe has no modules. The verifier reconstructs the original setup, including the zero payment receiver. Confirm those fields before committing gas. Exercise outgoing transfers on a fork. A real Safe transaction consumes nonce zero.

   For a direct Safe 1.5.0 setup, pass three confirmed public addresses in the intended order. This tool cannot sign or send. Offline mode only prints a prediction. With `MAINNET_RPC_URL`, it additionally requires the factory simulation to return that address before printing unsigned transaction data.

   ```bash
   node scripts/release/prepare-sweep-safe.mjs --offline "$OWNER_1" "$OWNER_2" "$OWNER_3"
   node scripts/release/prepare-sweep-safe.mjs "$OWNER_1" "$OWNER_2" "$OWNER_3"
   ```

   A prediction cannot substitute for an actual deployment. Check the creation receipt and rerun the release verifier on the live Safe.

6. **The inputs file is final**, committed and tagged. Check it against the published tree:

```bash
node scripts/release/check-merkle.mjs .context/data/rewards/output/merkle.json release/mainnet-inputs.json
```

It rebuilds the root from the leaves, checks the sum equals `participationTotalWei`, and verifies every published proof.

## 2. Release gate

From a clean checkout of the release tag, use Foundry 1.2.3 and the pinned dependencies. The creation-code checks cover solc metadata, which also includes remappings. If a hash changes, investigate before signing or publishing addresses.

```bash
forge build --sizes --no-cache
node --test scripts/release/*.test.mjs
forge test --no-match-path 'test/fork/*' --gas-limit 18446744073709551615
# Set MAINNET_RPC_URL to an archive RPC and REHEARSAL_BLOCK to a block after
# sweep Safe creation and CON-04, before the first deployment transaction.
node scripts/fork/extract-web-constants.mjs
node scripts/fork/build-census.mjs --block 25968000
forge test --match-path 'test/fork/*' --gas-limit 18446744073709551615
REHEARSAL_INPUTS=release/mainnet-inputs.json bash scripts/release/rehearse-mainnet-fork.sh
```

The offline suite simulates all 3,016 participation payouts with synthetic legacy ownership and checks the day-365 latch and day-730 sweep. The fork suite checks real holder behaviour. It requires `MAINNET_RPC_URL`. Never use `FORK_OPTIONAL=1` for the release gate.

The rehearsal always uses the release tree, amounts and salt. Before the sweep Safe exists, the default rehearsal at SNAP-01 (26,357,918) creates a local stand-in. Its addresses and hashes are for testing only. For the release gate, set `REHEARSAL_INPUTS=release/mainnet-inputs.json` explicitly to refuse a stand-in and set `REHEARSAL_BLOCK` as above. The configured Safe rehearsal requires GOV-02, zero CoW USDC allowance and sufficient native ETH at that block. It checks the deploy and verify commands, wrong-key rejection, rerun behaviour and final accounting.

## 3. Dry run and pre-announcement

Anyone can run this. It sends nothing and needs no key:

```bash
forge script script/DeployMainnet.s.sol --rpc-url <your RPC>
```

It prints all eight addresses, each expected runtime codehash, the estimated gas, and the INIT-01 calldata. Publish them before deploying. They cannot change unless the source or the inputs file changes.

## 4. Deploy

```bash
forge script script/DeployMainnet.s.sol --rpc-url <RPC> --broadcast --slow \
  --ledger --sender 0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6 --mnemonic-derivation-paths "<deployer derivation path>"
```

Before it sends anything, the script checks the chain, the factory and the legacy supply. It then checks the sweep Safe's proxy, singleton, owners, threshold, modules and guard. Last, it checks that the deployer balance covers the estimated gas at twice the base fee plus a 2 gwei tip.

Every part whose address already holds code is skipped. That makes these cases harmless:

- **Interrupted run.** Run the same command again. It sends only the missing parts.
- **Front-run.** Someone else paid for a part. The code there is the canonical code by construction, so the script skips it.
- **ETH already at the predicted distributor address.** It deploys normally. Forced ETH does not change `basePerPunk`; it ends up in the latch pot or the sweep.

After broadcasting, the script requires every address to hold code equal to the local compile. Send no ETH to any of the contracts.

## 5. Public verification

### Etherscan

Verify the four logic contracts. `VerifyMainnet.s.sol` prints the exact commands with constructor arguments; the shape is:

```bash
export ETHERSCAN_API_KEY=<key>
forge verify-contract <descriptor>  src/PackedDescriptorV2.sol:PackedDescriptorV2           --chain mainnet --watch --constructor-args <abi-encoded chunk0, chunk1, chunk2>
forge verify-contract <renderer>    src/RendererV2.sol:RendererV2                           --chain mainnet --watch --constructor-args <abi-encoded art, descriptor>
forge verify-contract <distributor> src/RewardsDistributor.sol:RewardsDistributor           --chain mainnet --watch --constructor-args <abi-encoded root, total, sweep, target, Safe, 1, legacy>
forge verify-contract <token>       src/ExpansionPunksOnchainV2.sol:ExpansionPunksOnchainV2 --chain mainnet --watch --constructor-args <abi-encoded renderer, legacy, distributor, codehash>
```

The compiler settings come from `foundry.toml`: solc 0.8.27, optimizer on, 200 runs, `via_ir = false`. Etherscan shows the factory `0x4e59…956C` as the creator, which is expected for factory deployments.

**Every contract must show "Exact Match".** Etherscan labels any contract whose runtime resembles a verified one as "Similar Match", and a seeded counterfeit would get that green tick too. Do not accept it. Optionally also verify on Sourcify (`--verifier sourcify`).

The four SSTORE2 pointers have no Solidity source. They are verified by codehash: `keccak256(0x00 || payload)` must equal the constants in `PackedDescriptorV2` and `RendererV2`. The verifier checks this.

### The independent verifier

Run it with your own node or provider, from your own clean checkout of the release tag:

```bash
forge build
node scripts/release/check-merkle.mjs <published merkle.json> release/mainnet-inputs.json
forge script script/VerifyMainnet.s.sol --rpc-url <your RPC>
```

`check-merkle.mjs` rebuilds the root from the published tree, checks that the leaves sum to `participationTotal`, verifies every proof, and refuses duplicate addresses, zero amounts and malformed addresses.

It takes no addresses from anyone, and it:

1. recomputes all eight CREATE2 addresses from source and the inputs file;
2. requires each to hold code equal to a local compile of the same initcode;
3. reads every immutable and the wiring between the parts, and renders token 10000;
4. requires a clean distributor (not initialized, no credits, `participationPaid == 0`) and `totalMigrated() == 0`;
5. checks the legacy supply;
6. checks the treasury Safe: proxy code, the singleton read straight from storage (1.3.0), the fallback handler read straight from storage (none, or that release's own), the ten owners, threshold 3, no modules, no guard, and a balance of at least `fundingTarget`;
7. checks the sweep Safe's canonical proxy, singleton and fallback handler for its release (1.3.0, 1.4.1 or 1.5.0), the listed owners (3 to 10), threshold 2, no modules, no guard, the reviewed transaction nonce and the exact factory creation address, rebuilt with the declared setup (direct, or Safe 1.5.0's `SafeToL2Setup`);
8. executes INIT-01 on a local fork through the treasury Safe's own `execTransaction`, then migrates one punk to show migration opens, and discards all of it;
9. prints the Safe transaction and its `safeTxHash`, domain hash and message hash.

A different RPC per verifier is what makes the checks independent. One verifier on one provider proves only what that provider reports.

### The window

Publish the eight addresses, the Etherscan links and one full verifier output, then wait **72 hours** before collecting INIT-01 signatures. Holders and signers use that time to run the verifier themselves. Anything that disagrees stops the release.

## 6. INIT-01

Re-run the verifier immediately before proposing, because the printed hash depends on the Safe nonce.

| Field | Value |
| --- | --- |
| Safe | `0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c` |
| To | the `RewardsDistributor` address |
| Value | `fundingTargetWei`, exact |
| Data | `initialize(token, tokenCodehash)` as printed |
| Operation | 0 (CALL) |
| safeTxGas, baseGas, gasPrice | 0 |
| gasToken, refundReceiver | zero address |

Each signer runs `check-merkle.mjs` and the verifier themselves, then confirms that the `safeTxHash` in the Safe app equals the hash their own verifier run printed. On a hardware wallet, compare the domain hash and message hash too. Decoding the calldata alone is not enough: the root, totals and sweep receiver are distributor immutables, not calldata, and only the verifier checks them.

Never bundle INIT-01 with another transaction. If it reverts, the ETH stays in the Safe.

After execution, read and publish: `token`, the token's runtime codehash (`cast codehash <token>`, equal to the `tokenCodehash` argument of INIT-01), `start` (the block timestamp), `basePerPunk`, and the distributor balance. The balance is at least `fundingTarget`; any excess is forced ETH or donation. The verifier now reports "distributor is already initialized", which is expected.

## 7. Launch checks

1. Migrate one controlled token. The legacy token moves to `0x…dEaD`, the V2 token keeps its ID, and `migratedCount` increments.
2. Point the website at the eight verified addresses, the deployment block and the Merkle URL.
3. Run the 10,000-token render verifier at a pinned block.
4. Copy [`templates/mainnet-deployment-record.md`](templates/mainnet-deployment-record.md) to `docs/mainnet-deployment-record.md` and fill it with every address, transaction hash, constructor value and verifier output.

## 8. Abort and recovery

| Situation | Action |
| --- | --- |
| Script refuses an input | Fix the published inputs file through a new commit and tag. The addresses change, so re-announce them |
| Deploy interrupted or partly front-run | Rerun the deploy command. It sends only what is missing |
| Wrong key supplied | forge refuses with "No associated wallet". Nothing is sent |
| Deployer balance pre-flight fails | Top up the deployer and rerun |
| Verifier fails on any check | Do not propose INIT-01. Publish what disagreed |
| Treasury owners or threshold changed | Update `treasuryOwners()` in `MainnetRelease.sol` by commit. Addresses do not change |
| Safe nonce moved after proposal | Re-run the verifier and re-propose at the new nonce |
| Threshold signed, then the release is abandoned | Execute a same-nonce cancellation in the Safe before anything else |
| Mismatch found after INIT-01 | There is no rollback. Treat it as a launch-blocking incident |

## Known limitations to publish before announcing migration

These come from the 2026-09-14 mainnet-fork hardening run. See `docs/fork-hardening-findings-2026-09-14.md`.

- **177 punks sit in an NFTX vault** (`0x1A84CB84603D045eFC7c09c03C4a179145094927`, vault #255). The vault cannot call `migrate`. Those punks migrate only if XPUNK holders redeem them to an address that can. Redemption after the 365-day reward window earns no base reward at all, only late-migration credit. Say this early and plainly; it affects real holders.
- **Two punks are permanently stranded** at the dead address (`18680`, `19039`), and one (`0x76BE3b62…`, the Parallel TCG contract) is effectively lost. Their base shares flow to the latch pot.
- **Up to 189 punks may never migrate**, held by contracts with no call path. That figure is a conservative ceiling: several are owner-controlled proxies whose owners can act.
- **Two holders cannot receive the base reward push** and would hold a `pending[]` credit recoverable only through `withdrawPending` within 365 days. Both are also unable to migrate, so in practice they never accrue one.
- Base rewards for punks that never migrate are not lost to the DAO. They remain in the distributor and reach migrated holders through the latch pot.
- If a migration's reward hook ever fails, the token emits `RewardsHookFailed` and the migration stands without rewards. There is no retry. Testing found no legitimate migration that reaches this path.
