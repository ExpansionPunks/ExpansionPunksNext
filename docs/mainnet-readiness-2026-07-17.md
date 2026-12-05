# Mainnet V2 readiness review

> Superseded 2026-10-25 for the deploy path. `DeployRewards`, `DeployV2`, `PrepareSafeInitialization` and the release manifest are deleted. See the [mainnet deployment runbook](mainnet-deployment-runbook.md).

Last updated: 2026-08-06 after the directional security audit remediation.

## Verdict

**Do not broadcast mainnet transactions yet.** The remediated V2 contracts and production scripts pass the current technical gates, but deployment remains blocked on live reserve finalization, immutable economic inputs, a clean release commit, independent calldata review, and treasury Safe approval.

The authoritative operator procedure is [`mainnet-deployment-runbook.md`](mainnet-deployment-runbook.md). The audit remediation that followed is summarised in [`contract-reading-pack.md`](contract-reading-pack.md).

## Current green gates

- Canonical art validation covers all 10,000 compositions and the V2 stack uses 199 direct-RLE traits, one immutable art blob, three packed-descriptor blobs, and runtime-codehash commitments.
- All 10,000 V2 direct renders and all ten 1,000-token tokenURI parity shards pass.
- The broad suite passes 265/265 tests; the targeted remediation suite passes 65/65 tests, including 256-run conservation and final-boundary batch fuzz campaigns.
- Runtime sizes remain below EIP-170: `ExpansionPunksOnchainV2` 6,335 bytes, `RewardsDistributor` 6,291 bytes, and `RendererV2` 8,622 bytes.
- Slither analyzed 42 contracts with 101 detectors. Its 238 warnings were manually triaged; no new fund-loss path was identified in the remediation.
- The Merkle artifact stores numeric `chainId`; deployment and claims bind to the immutable distribution chain.
- The V1 deployment entry point is disabled.

## Remediated deployment security model

- Production scripts hardcode Ethereum mainnet and the legacy collection address.
- The deployment EOA deploys the distributor empty and never controls treasury reward ETH.
- The EOA deploys the immutable V2 art/token stack and pins the distributor runtime codehash.
- The distributor and token verify each other's address, runtime codehash, and legacy-contract commitment.
- No legacy NFT can migrate before the distributor is initialized successfully.
- The Safe performs one exact-value payable `initialize(token, tokenCodehash)` transaction after independent verification.
- Direct prefunding is rejected. Forced ETH is tolerated but cannot change `basePerPunk` or block initialization.
- Reward capacity and divisor are 10,000; production scripts require all five reserves to be minted first.

## Required before broadcast

### Legacy supply

- [ ] Mint and record reserve IDs `10033`, `13192`, `14087`, `17503`, and `19848`.
- [ ] Independently verify live `totalSupply() = 10000`, `numTokens() = 10000`, and `getReservedLeft() = 0`.

### Economic and governance inputs

- [ ] Ratify the final distributable treasury tally and exact base/participation amounts in wei.
- [ ] Regenerate allocations, proofs, Merkle root, public manifest, website data, and release manifest for the final participation amount.
- [ ] Approve the immutable Safe initializer and terminal sweep address.
- [ ] Retain and record the Safe threshold through initialization. Signatures may be collected asynchronously; no 1-of-1 conversion is required.
- [ ] Record the deployment EOA, production host, RPC, domain, and Merkle publication URL.

### Release freeze

- [ ] Commit the remediation and produce a clean release manifest from the exact commit.
- [ ] Re-run build, targeted/broad tests, V2 exhaustive render/parity gates, and static-analysis disposition from that clean checkout.
- [ ] Independently compare generated art/data hashes and every constructor input.
- [ ] Decide whether to obtain an external audit of the final commit or explicitly accept internal-review-only risk.

## Deployment and Safe sequence

1. Run `DeployRewards.s.sol`; verify constructor values, source, balance, and distributor runtime codehash.
2. Run `DeployV2.s.sol` with the independently observed distributor codehash; verify all art, descriptor, renderer, token, and legacy commitments.
3. Run read-only `PrepareSafeInitialization.s.sol`; independently decode and simulate the printed target, exact value, and calldata.
4. Collect Safe approvals asynchronously and execute that single transaction.
5. Verify the distributor's token/codehash/start/base state before enabling migration.

A reverted initialization leaves the supplied ETH in the Safe. An incomplete EOA deployment cannot lose treasury funds because no reward value has left the Safe.

## Required between initialization and public launch

- [ ] Verify all production source contracts through Etherscan.
- [ ] Publish constructor values, transaction hashes, deployment blocks, all SSTORE2 pointers, and expected/observed runtime codehashes.
- [ ] Run the deployed 10,000-token renderer/metadata verifier at a pinned block.
- [ ] Confirm the public Merkle file matches the onchain root, participation total, and `chainId = 1`.
- [ ] Perform one controlled migration and confirm dead-address legacy ownership, same-ID mint, reward accounting, and website refresh.
- [ ] Publish the final evidence package before announcing migration.

## Candidate values—not deployment authority

- Deploy target: `ExpansionPunksOnchainV2` + `RendererV2` + `PackedDescriptorV2` + `RewardsDistributor`
- Historical participation candidate: `13,371,700,000,000,000,000 wei`
- Historical candidate root: `0x1efe5d0dee4b06382526532ab232d136caaf6bb38f23f5a45b897ad055a39900`
- Historical base candidate: `17,828,900,000,000,000,000 wei`
- Historical base payment at the remediated 10,000 divisor: `1,782,890,000,000 wei` per punk
- Historical base division remainder: `0 wei`
- Historical total reward funding: `31,200,600,000,000,000,000 wei`
- Sweep address: **unset**
- Mainnet contracts: **not deployed**

Any contract, artifact, economic input, Safe/sweep address, or Merkle change invalidates the corresponding release evidence and requires regeneration.
