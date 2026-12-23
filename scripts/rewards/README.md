# Participation-reward pipeline

Computes the XIP 25 participation-reward allocation: reads the full ownership
history of the original ExpansionPunks contract plus Snapshot governance history,
derives per-wallet metrics, applies a config-driven rubric, and emits a Merkle
tree for the participation claims in the onchain `RewardsDistributor`.

Pool: **12.049430118615795684 ETH** (final 30% bucket,
`docs/treasury-snapshot-final.md`).

## Setup

Put mainnet endpoints in `scripts/rewards/.env` (gitignored):

```
INFURA_RPC=https://mainnet.infura.io/v3/<key>
ALCHEMY_RPC=https://eth-mainnet.g.alchemy.com/v2/<key>
```

Infura is preferred for the Transfer scan: its `eth_getLogs` is bounded by result
count (~10k logs, handled by adaptive range-halving), so it covers wide block
ranges. Alchemy's free tier caps `eth_getLogs` at a **10-block** range (unusable
for a full-history scan) and is only a fallback.

Python deps: `requests` (stdlib otherwise). Node deps for Merkle: `merkletreejs`,
`keccak256` (`npm install merkletreejs keccak256`).

## Run

```
powershell -File scripts/rewards/run-all.ps1            # pin snapshot to latest
powershell -File scripts/rewards/run-all.ps1 -Block N   # pin to an explicit block
```

Or stage by stage (each writes under `.context/data/rewards/`):

| Stage | Script | Output |
|---|---|---|
| 1a transfers | `fetch_transfers.py` | `raw/transfers.jsonl`, `raw/block-timestamps.json`, `raw/cursor.json` |
| 1b votes | `fetch_votes.py` | `snapshot/proposals.json`, `snapshot/votes.jsonl` |
| 2a timeline | `build_timeline.py` | `derived/token-timeline.json` |
| 2b metrics | `build_wallet_metrics.py` | `derived/wallet-metrics.json` |
| 2.5 explore | `explore_metrics.py` | a local exploration note (not published) |
| 3a score | `score.py` | `output/scores.json` |
| 3b allocate | `allocate.py` | `output/allocations.json`, `output/claims.csv` |
| 4a merkle | `build-merkle.mjs` | `output/merkle.json` |
| 4b manifest | `write_manifest.py` | `manifest.json` |

`fetch_transfers.py` is resumable (re-run to continue from `cursor.json`); pass
`--reset` to repin and start over.

## Provisional preview (holder reward checker)

The published allocation uses cutoff block 25,529,960. A later "retaken" variant was built for
comparison and rejected on 2026-12-21; its data is not published.

```
powershell -File scripts/rewards/run-provisional.ps1                  # retaken variant at the latest finalized block
powershell -File scripts/rewards/run-provisional.ps1 -Block 26268979  # reproduce a pinned retaken run
```

This builds preview data for the website's reward checker from the published rubric and
exclusions, at a provisional pool derived from a treasury inventory (the `-EthBalance`,
`-WethBalance`, `-UsdcQuoteEth`, `-CoreLiquidEth` and `-Xip24Eth` parameters). It reads the
production caches and never writes `output/` or `manifest.json`. Outputs go to
`.context/data/rewards/provisional-<date>/`:

- `pools.json` holds the exact-wei split and the `basePerPunk` the contract would derive.
- `published-cutoff/` scores at the published cutoff block 25,529,960. This is the web default.
- `retaken-<block>/` extends transfers and votes to a later block. Comparison only; this variant was rejected.
- `comparison.json` lists recipient and payout movement between the release candidate and both variants.

Each variant has `output/` (scores, allocations, a provisional Merkle tree) and `preview/`
(`index.json` header plus 16 address-prefix shards). The preview step fails unless the leaves
sum to exactly the participation total.

Three env overrides drive this, read from the process environment only: `REWARDS_POOL_WEI`
(provisional pool, relaxes the finalizer's rubric pins and blocks `write_manifest.py`),
`REWARDS_DATA_ROOT` (caches) and `REWARDS_OUTPUT_DIR`. `fetch_transfers.py --extend-to N|finalized`
moves a completed scan forward without rescanning history.

## Interactive tuner

`python scripts/rewards/build_tuner.py` regenerates a self-contained
`output/rubric-tuner.html` from the real metrics + current rubric. Open it in a
browser to drag every point-value knob and watch recipients, average/median per
wallet, the reward distribution histogram, top-20, category + governance shares,
and concentration (Gini/Lorenz) update live. Read-only on the data. **Export**
downloads a tuned `rubric.json` — drop it into `config/`, re-run `score.py` +
`allocate.py`. The in-browser scoring is parity-checked against `score.py`.

## Rubric (secret)

`config/rubric.json` and `config/exclusions.json` are **gitignored** until the
post-snapshot public reveal (XIP 25 commitment). Their sha256 is recorded in
`manifest.json` so the later reveal is tamper-evident. Edit weights in
`rubric.json`; re-run from stage 3a — no code change needed.

Current model (`additive-points`, v0.3.0-draft): each rule awards points
(`flat` / `per_unit` with cap / `scaled`); points sum per wallet. On top:
- **multipliers** — e.g. holder∩voter "real member" bonus (×1.4 if held ≥1y AND voted)
- **eligibility** — `min_points` floor + `min_history_days` just-in-time filter
- **allocation shape** — `transform` (linear/sqrt/power) flattens the tail, and
  `min_payout_eth` prunes dust and redistributes (see the `allocation` block)

Signals span minting, holding (token-days, diamond-hand), loyalty (held-since-mint,
**held-through-bear**), governance (vote-rate, authorship, **gov-longevity**,
**contentious-vote credit**). Raw current-holdings count is deliberately NOT a
lever (base reward already pays per-punk). The weights are final for
this distribution and recorded in `docs/rewards/participation-rubric-v1.json`. Discord activity is not
scored.

## Reproducibility

Pin a snapshot block (never `latest` for production). Same block + same config
hashes → byte-identical `scores.json` and `merkle.json`. `manifest.json` records
the block, contract, space, pool, and input hashes for public verification.

The Merkle leaf convention (`keccak256(abi.encodePacked(uint256 chainId, address, uint256))`,
chain id 1, sorted pairs) is cross-checked against OpenZeppelin `MerkleProof` in
`test/ParticipationMerkle.t.sol`.
