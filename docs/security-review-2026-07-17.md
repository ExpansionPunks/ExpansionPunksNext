# Security review - 2026-07-17

> Superseded 2026-10-25 for the deploy path. `DeployRewards.s.sol` and `DeployV2.s.sol` are deleted, and mainnet now deploys with `script/DeployMainnet.s.sol`. See the [mainnet deployment runbook](mainnet-deployment-runbook.md).

## Scope

Internal readiness review of the intended V2 deployment path:

- `PackedDescriptorV2`, `RendererV2`, and their four committed SSTORE2 payloads;
- `ExpansionPunksOnchainV2`, which inherits the V1 migration and reward-hook logic;
- `RewardsDistributor`, `DeployRewards.s.sol`, and `DeployV2.s.sol`;
- the holder migration, inventory, and reward-claim paths.

V1 remains in the repository as reference and A/B evidence, but `DeployV2.s.sol` is the intended production art/token path.

## Current candidate results

```powershell
python scripts/generate_v2_data.py
forge build --sizes
forge test --no-match-test "test_sweep_allTokensRenderUnderBlockLimit|test_sweepAllDirectTokens"
forge test --match-test test_sweepAllDirectTokens --gas-limit 9223372036854775807
slither . --exclude-dependencies
```

- Standard suite: 254/254 passed.
- End-to-end migration/render/rewards rehearsal: passed in the V2 implementation task.
- V2 exhaustive renderer sweep: 10,000/10,000 rendered, zero reverts.
- V2 worst case: punk #13016 at 3,894,824 gas.
- Exhaustive packed descriptor/type parity: 10,000/10,000 match V1.
- Exhaustive tokenURI parity: 10,000/10,000 tokens are byte-exact with V1 across ten release-test shards.
- RendererV2 runtime: 8,622 bytes; PackedDescriptorV2 runtime: 3,086 bytes.
- Full V2 art-stack deployment measurement: 15,922,677 gas, 83.7% below V1.
- Broadcast rehearsal: DeployRewards + funding + DeployV2 passed; actual deployer gas was 19,671,290.
- Recovery rehearsal: pending-transaction `--resume` passed; exact-payload rebroadcast at the preserved nonce recovered a deliberately dropped token transaction.
- Slither: 61 heuristic results across all 41 V1+V2 contracts; it exits nonzero when findings exist.

These results describe the current working candidate. They must be rerun from the final clean V2 commit.

## V2 Slither disposition

| Detector | Disposition |
|---|---|
| PackedDescriptorV2 assembly read | Deliberate five-byte cross-chunk extraction from immutable SSTORE2 code. Constructor codehash checks reject mutated/swapped blobs; exhaustive 10,000-record parity and boundary tests pass. |
| Divide before multiply in chunk addressing | `chunkIndex = offset / CHUNK_BYTES` followed by remainder reconstruction; integer chunk addressing, not value arithmetic or precision loss. |
| Descriptor cyclomatic complexity | Fixed, bounded decoding of eleven optional packed fields. Every possible production record is exercised by exhaustive parity tests. |
| Uninitialized local counters/buffers | Solidity zero-initialization is intentional for cursors, counters, and compositing buffers; exhaustive production fixtures pass. |
| Renderer alpha divide before multiply | Intentionally preserves the validated V1 pixel pipeline. Selected tokenURIs are byte-exact and the canonical V2 output gate remains a release requirement. |
| Dynamic `abi.encodePacked` JSON fragments | Concatenates already-formed JSON strings; not used as a signature, hash boundary, or ambiguous decoder input. |
| Reentrancy / low-level calls | Inherited V1 migration/reward behavior. Entry points and claims use `nonReentrant`; accounting is updated before transfer or reverted atomically. Reverting, gas-burning, returndata-bomb, and reentrant receiver tests pass. |
| Calls/costly operations in loops | Migration is capped at 25. V2 rendering loops are bounded by committed fixture data and the 10,000-token gas sweep. |
| Timestamp comparisons | Required by the 12- and 24-month reward lifecycle; no miner-profitable sub-minute boundary assumption. |
| Different pragmas / naming / missing interfaces | Dependency and style findings without runtime impact; production compilation is pinned to Solidity 0.8.27. |

No automated finding is classified here as an unresolved exploitable V2 issue. This is not an independent audit.

## Residual risk

- V2 introduces new packed-decoding assembly and direct-RLE rendering code even though migration and rewards are inherited.
- The exhaustive V1/V2 parity gate takes about 6.3 minutes locally and must be rerun from the frozen release commit.
- Deployment is immutable and combines a nonce-sensitive two-script sequence with treasury funding.
- A wrong Merkle root, funding amount, sweep address, blob, or constructor address cannot be repaired after deployment.
- The nonce-sensitive recovery procedure depends on preserving the deployer nonce and broadcast artifact; a lost mempool transaction may require exact-payload rebroadcast rather than `--resume` alone.
- Mainnet provider, wallet-extension, marketplace, and hosting behavior need a controlled launch smoke test.
- An independent V2 review has not been completed. Governance/signers must obtain one or explicitly accept that risk.
- `npm audit --omit=dev` reports 9 high and 29 moderate transitive advisories, concentrated in the Wagmi 2 wallet-connector graph. No critical advisory is present.
