# xPunksOnchain

This repository holds everything behind the onchain migration of ExpansionPunks. That means the contracts, the art data they store, the reward calculation, and the treasury record. The website links here for every claim it makes. Each file you might doubt comes with a command that rebuilds it, so you can check our work instead of trusting it.

**Status: live.** The contracts went live on Ethereum mainnet on 21 December 2026. The DAO treasury funded the reward contract on 24 December 2026, which opened migration. Addresses, transaction hashes and verification output are in the [deployment record](docs/mainnet-deployment-record.md).

Base and participation rewards close on 24 December 2027 at 21:04:35 UTC. Migration itself never closes.

## Official channels

| | |
| --- | --- |
| Website | https://xpunksonchain.netlify.app |
| X | [@xPunks_Onchain](https://x.com/xPunks_Onchain) |
| Discord | https://discord.gg/RJrMPkqgf |

ExpansionPunks continues as a community project. Holders voted for XIP 24, which puts the art fully onchain so it lives on without anyone keeping a server running, and for XIP 25, which sunsets the DAO and returns its treasury to holders. Nobody from the project will DM you first.

Everything here is open source under the [MIT licence](LICENSE), provided as is and without warranty. A developer contracted by ExpansionDAO under XIP 24 built and deployed it; using it is your own decision and at your own risk.

## What you can check

| Claim | How you check it | What you need |
| --- | --- | --- |
| The onchain art is the original art | Rebuild the art payloads from the 200 layer PNGs. Then compare all 10,000 onchain renders with the IPFS images. | Python. An RPC for the render comparison. |
| The deployed contracts are this source | Compile, then run `script/VerifyMainnet.s.sol` against your own RPC | Foundry and an RPC |
| The reward amounts follow the published rules | Rebuild the Merkle tree from the published inputs, or re-fetch the inputs from the chain | Python and Node. An RPC only to re-fetch. |
| The treasury moves match the plan | Compare each executed transaction with the public checklist | An RPC or a block explorer |
| The deployment works against real mainnet state | Run the deployment, the Safe funding call, migrations, claims, and the sweep on a local mainnet fork | Foundry, Node, and an archive RPC |

Most checks end with `git diff --exit-code`. The scripts write their output to the same paths as the committed copies. If the diff is empty, you got the same bytes we did.

## Get the code

```bash
git clone --recurse-submodules https://github.com/ExpansionPunks/ExpansionPunksNext
cd ExpansionPunksNext
python -m pip install -r requirements.txt
npm ci
```

`lib/` holds solady, OpenZeppelin Contracts, and forge-std as git submodules. Each one is pinned to the exact commit the deployment was compiled from. If you cloned without `--recurse-submodules`, run `git submodule update --init`.

Use [Foundry](https://getfoundry.sh) 1.2.3 for the contract steps. Foundry downloads solc 0.8.27 on the first build.

## 1. Check the art

The art lives onchain as four SSTORE2 data contracts: one art payload and three descriptor chunks. `RendererV2` and `PackedDescriptorV2` hardcode the codehash of each one and revert at deployment if a pointer does not match. So the question is whether those four payloads really come from the original collection.

Rebuild the V1 fixtures from the layer PNGs and the creators' `metadata.csv`:

```bash
python scripts/public/check_layer_fixtures.py
```

It runs the original encoders into a scratch directory and compares every output with `deployment-data/`. It also checks each punk's layer list against the `magick convert` command in `metadata.csv`. Expect `20/20 checks passed`.

Rebuild the four payloads from those fixtures:

```bash
python scripts/generate_v2_data.py
git diff --exit-code deployment-data/v2
```

`deployment-data/v2/manifest.json` lists the sha256 and the SSTORE2 runtime codehash of each payload. Compare the codehashes with the constants in `src/RendererV2.sol` and `src/PackedDescriptorV2.sol`.

Finally, compare what the contract renders with the original images on IPFS:

```bash
python verify/compare.py --rpc "$RPC" --renderer <RendererV2 address> --tokens 10000-19999
python verify/build_report.py
```

This takes a while for all 10,000 and caches as it goes. The committed report in `verify/report/` matches the mainnet renderer byte for byte. See [verify/README.md](verify/README.md) for the classification of differences.

## 2. Check the contracts

```bash
forge build
forge test --no-match-path 'test/fork/*' --no-match-test 'test_(sweepAllDirectTokens|tokenURIParityShard[0-9]{2})'
forge script script/VerifyMainnet.s.sol --rpc-url "$RPC"
```

The second command runs the unit, audit, and release tests. It needs no RPC. Two groups run separately because they are slow or need mainnet state:

- `forge test --match-test 'test_(sweepAllDirectTokens|tokenURIParityShard[0-9]{2})' --gas-limit 18446744073709551615` renders all 10,000 punks. It also compares every `tokenURI` with hashes recorded from the original V1 renderer before that code was removed, so it proves the shipped renderer returns the same bytes.
- Set `MAINNET_RPC_URL` to an archive RPC. Run `node scripts/fork/build-census.mjs --block 25968000` and `node scripts/fork/extract-web-constants.mjs` to generate the fixtures, then `forge test --match-path 'test/fork/*' --gas-limit 18446744073709551615`. Without the RPC the fork tests fail. Set `FORK_OPTIONAL=1` to report them as skipped instead.

`VerifyMainnet.s.sol` is read-only. It takes no arguments and no addresses from anyone. It reads the committed `release/mainnet-inputs.json` and the payloads in `deployment-data/v2/`. All eight contracts are created through the deterministic deployment proxy at `0x4e59b44847b379578588920cA78FbF26c0B4956C`. A CREATE2 address is a hash of the factory, the salt, and the creation code. The script rebuilds that creation code from your local compile and the published constructor values, then recomputes each address. A match proves the code at that address is the code you compiled. The script then reads every immutable value, the wiring between the contracts, the legacy supply, and the configuration of both Safes. It simulates the Safe's funding call on a fork and prints the Safe transaction hash to expect.

`foundry.toml` pins solc 0.8.27, Cancun, the optimizer at 200 runs, `via_ir` off and the import remappings. The metadata hash is the default IPFS one. The release tests compare the creation code of all four contracts including this metadata. Foundry hashes sources with LF line endings, and `.gitattributes` keeps every file LF on checkout.

On Etherscan, each logic contract should show **Exact Match**. Do not accept "Similar Match". Etherscan shows that for any contract whose code resembles a verified one, including a copy at a different address.

## 3. Check the rewards

[docs/rewards/README.md](docs/rewards/README.md) explains the rubric and the exclusions. [docs/public/reward-accounting.md](docs/public/reward-accounting.md) explains how the treasury snapshot becomes the base and participation pools.

Rebuild the Merkle tree from the published allocations:

```bash
node scripts/rewards/build-merkle.mjs
git diff --exit-code .context/data/rewards/output/merkle.json
cast call <RewardsDistributor address> "merkleRoot()(bytes32)" --rpc-url "$RPC"
cast call <RewardsDistributor address> "participationTotal()(uint256)" --rpc-url "$RPC"
```

The root and the total must equal `root` and the sum of the leaves in `merkle.json`.

Rebuild the allocations from the published transfer history and Snapshot votes. This step needs no RPC:

```bash
python scripts/rewards/build_timeline.py
python scripts/rewards/build_wallet_metrics.py
python scripts/rewards/finalize_balanced.py
node scripts/rewards/build-merkle.mjs
git diff --exit-code .context/data/rewards/output
```

To re-fetch the inputs from the chain instead of trusting ours, write them to a scratch directory and compare the hashes with `.context/data/rewards/manifest.json`:

```bash
export REWARDS_DATA_ROOT=/tmp/xpunks-rewards
export MAINNET_RPC_URL=<your RPC>
python scripts/rewards/fetch_transfers.py --block 25529960
python scripts/rewards/fetch_votes.py
sha256sum "$REWARDS_DATA_ROOT/raw/transfers.jsonl"
```

The transfer scan reads about 30,800 `Transfer` events with `eth_getLogs` and then the timestamp of each block that holds one. The output is about 8 MB. Use a provider whose `eth_getLogs` accepts wide block ranges. Infura does. Alchemy's free tier caps a query at 10 blocks. Votes come from the public Snapshot API and need no key.

## 4. Check the treasury

[docs/public/transaction-checklist.md](docs/public/transaction-checklist.md) lists every planned treasury transaction in order, with its ID. After each one executes, [docs/public/treasury-ledger.md](docs/public/treasury-ledger.md) records the transaction hash, the Safe transaction hash, and the block.

```bash
cast tx <hash> --rpc-url "$RPC"
cast receipt <hash> --rpc-url "$RPC"
```

The final snapshot in [docs/treasury-snapshot-final.md](docs/treasury-snapshot-final.md) pins a block and lists the `cast call` reads behind each balance. Run them yourself with `--block <snapshot block>` to get the same numbers. The pool split is arithmetic on that one total.

## 5. Rehearse the release and verify it

Two commands cover the deployment. Anyone can run both. Neither needs a key, and neither sends a transaction to a real network.

```bash
export MAINNET_RPC_URL=<your archive RPC>
bash scripts/release/rehearse-mainnet-fork.sh
forge script script/VerifyMainnet.s.sol --rpc-url <your RPC>
```

`rehearse-mainnet-fork.sh` starts a local anvil fork of mainnet and runs the whole release on it in order. It covers the signerless dry run, a refused wrong key, the deploy and a no-op rerun, `VerifyMainnet`, and the treasury Safe's funding call (INIT-01) through the real Safe contract. It then migrates real holders, makes participation claims, moves the clock to day 365 for the latch and day 730 for the sweep, and runs the attack checks. It ends with a to-the-wei account of every ETH movement from the distributor's logs. It prints `REHEARSAL PASSED` and writes its logs to `test-output/rehearsal/`. One run takes about 10 minutes. It needs Foundry (`forge`, `cast`, `anvil`), Node with `npm ci` done, and an archive RPC.

The rehearsal reads `release/mainnet-inputs.json` and `.context/data/rewards/output/merkle.json`. The selected 2-of-4 Safe is recorded with its creation and test transactions. Set `REHEARSAL_INPUTS=release/mainnet-inputs.json` and a `REHEARSAL_BLOCK` after the sweep Safe test transaction at block 26,678,718 and before deployment at 26,680,098.

`VerifyMainnet.s.sol` is the check against the live chain, described in section 2. Run it with your own RPC, not one we give you. Before INIT-01 it prints the Safe transaction hash the treasury signers must see. After INIT-01 it reports that the distributor is already initialized, which is expected.

## Layout

```
src/                 Contracts as deployed
script/              Deploy and verify scripts, plus a local deploy against a mock legacy contract
test/                Unit, audit, and mainnet-fork tests
lib/                 Submodules: solady, openzeppelin-contracts, forge-std
release/             Mainnet constructor inputs, Safe transactions and evidence
layers/              The 200 original trait PNGs
metadata.csv         The creators' per-punk table
deployment-data/     Encoder fixtures, the four V2 payloads and their manifest
verify/              Onchain-vs-IPFS image comparison and report
.context/data/       Source data the encoders and reward scripts read
scripts/             Art encoders, reward pipeline, fork census, release rehearsal, checks
docs/                Holder guides, reward and treasury records, runbook
apps/web/            The website, deployed by Netlify
```

`.context/data/` keeps the path the scripts use in the development repo, so they run here unchanged.

## What is not here

This repository is cut from a private development repo by `scripts/public/stage-public-repo.py`. That script and its allowlist, `scripts/public/public-manifest.json`, show exactly what was copied. Everything else stayed private. That covers environment files and keys, working notes and drafts, superseded experiments, and cached downloads. None of those are needed for any check above.

## License

Code is MIT. See [LICENSE](LICENSE). The artwork is not covered by that license. See [NOTICE.md](NOTICE.md).
