# xPunksOnchain mainnet deployment record

> Status 2026-12-24: all eight contracts are deployed, publicly verified and funded. INIT-01 executed at treasury nonce 88 after the 72-hour verification window closed, which opened migration onchain. The first migration, punk #19734, succeeded. A participation claim has not been tested on mainnet yet. Every value below was read from Ethereum mainnet.

## Release identity

| Field | Value |
| --- | --- |
| Release tag | `site-v2` on the public repository (contains this record) |
| Git commit | `1f260ef17d8cebfa7b397b27a11a986b9f9f1dfa` (private repo; the deploy ran from this tree) |
| `release/mainnet-inputs.json` SHA-256 | `790e4909dfdeeb07ac5f7ba1b7bbaea1a64d1737dbe75e0277aa437b55b32e54` |
| Salt preimage and salt | `expansion-punks-onchain/mainnet/v2` → `0xbafdd1a35c02406992d09b92120ab6ef720e6f560a845f30a0461f8f8056caf2` |
| Deployment-data manifest SHA-256 | `3a8db752fdf3fdb2234fb0f033f7d63c5f40d56637aef8d5f0e21f3ddf545ee1` |
| Deployer | `0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6` (account nonces 140-147) |
| CREATE2 factory | `0x4e59b44847b379578588920cA78FbF26c0B4956C` |
| Treasury Safe | `0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c` (3-of-10) |
| Sweep Safe | `0xfc722228615A5ab06cBd390D5862305d0C93D9f9` (2-of-4, Safe 1.5.0 via SafeToL2Setup, reviewed nonce 1) |
| Allowance Module removal (GOV-02) | Done; confirmed at block 26,320,580 (modules empty) |
| Dry-run output published | Addresses posted in Discord before the deploy |
| Deployment blocks | 26,680,098 to 26,680,165 (2026-12-21 16:56:47 UTC to 2026-12-21 17:10:11 UTC) |
| Deployment cost | 0.005857370438133761 ETH for 19,626,674 gas |
| Verification window opened and closed | Record published on GitHub 2026-12-21 20:46 UTC, with all four logic contracts Exact Match on Etherscan and Sourcify. The 72-hour window counted from that publication and closed 2026-12-24 20:46 UTC |
| Verification block | 26,702,606 (2026-12-24 20:26 UTC): last `VerifyMainnet` run before INIT-01, PASS |
| Migration opened onchain | Block 26,702,796 (2026-12-24 21:04:35 UTC), by INIT-01. The announcement follows separately |

## Contracts

All are created by the CREATE2 factory, so Etherscan lists the factory as the creator. Source verification must read "Exact Match". "Similar Match" fails.

| Component | Address | Transaction | Block | Gas | Source verification |
| --- | --- | --- | ---: | ---: | --- |
| PackedDescriptorV2 | [`0xa84fB7949d8d1778a6c253d7De1e4bB35E6984dD`](https://etherscan.io/address/0xa84fB7949d8d1778a6c253d7De1e4bB35E6984dD#code) | [`0x84458996…`](https://etherscan.io/tx/0x84458996acf4c5448f1c198a44fbfa431242b42d555520d7d9bfc80eed2da941) | 26,680,101 | 730,307 | Exact Match on Etherscan; exact_match (creation and runtime) on Sourcify |
| RendererV2 | [`0x18d68e939bc89a4eE5Ab33008E830D6798E0C142`](https://etherscan.io/address/0x18d68e939bc89a4eE5Ab33008E830D6798E0C142#code) | [`0x00a619b4…`](https://etherscan.io/tx/0x00a619b4807649d52e03be35a48a7cd80e63e9e31e5e28174b09e996111b67df) | 26,680,103 | 1,842,542 | Exact Match on Etherscan; exact_match (creation and runtime) on Sourcify |
| RewardsDistributor | [`0xce5D7f00eB7759C03973b785A9b46ca76B507885`](https://etherscan.io/address/0xce5D7f00eB7759C03973b785A9b46ca76B507885#code) | [`0x89d2ca82…`](https://etherscan.io/tx/0x89d2ca82f4c740c49b458ad6985f83205e54b3e5bbc8cb0e101eb3da36180549) | 26,680,104 | 1,419,067 | Exact Match on Etherscan; exact_match (creation and runtime) on Sourcify |
| ExpansionPunksOnchainV2 | [`0x49e629252049Df49E355C8Bc977c44186D9AF395`](https://etherscan.io/address/0x49e629252049Df49E355C8Bc977c44186D9AF395#code) | [`0xdfe22cbf…`](https://etherscan.io/tx/0xdfe22cbfc418e4d3083afa4fefd188db2c871ac71078ac70aeb25da85bbca7b2) | 26,680,165 | 1,356,118 | Exact Match on Etherscan; exact_match (creation and runtime) on Sourcify |

Legacy contract: `0x0d0167a823c6619d430b1a96ad85b888bcf97c37`.

## Immutable data pointers

Each pointer's code is `0x00 || payload`, and the payload is byte-identical to the file in `deployment-data/v2/`.

| Payload | Pointer | Transaction | Block | Runtime codehash (expected = observed) |
| --- | --- | --- | ---: | --- |
| Descriptor chunk 0 (`packed_descriptor_chunk_0.bin`) | [`0x599bBE465d2b6479a20ffFF11e9846E4bb070713`](https://etherscan.io/address/0x599bBE465d2b6479a20ffFF11e9846E4bb070713#code) | [`0x530b2328…`](https://etherscan.io/tx/0x530b23288f469e9580e4650cd34cceeda183e462fabd4692f48732a09059cfa4) | 26,680,098 | `0xc0ce80b783fbf2d5286e1f5bafe58ca1c39a27c73ffa0b94a133ca084a394687` |
| Descriptor chunk 1 (`packed_descriptor_chunk_1.bin`) | [`0xd0d6fBCa4A4cb6D9bdcF5D073a4bE07D0a9E5A17`](https://etherscan.io/address/0xd0d6fBCa4A4cb6D9bdcF5D073a4bE07D0a9E5A17#code) | [`0x463e7d2a…`](https://etherscan.io/tx/0x463e7d2a6640edfb38523fb83532d66dcdd3d17fdd793179bad310211965ba34) | 26,680,099 | `0xaa90a769c785b922a168fed96f1caa5513c73cbabd4b8c1d8917f5f7a4390e9d` |
| Descriptor chunk 2 (`packed_descriptor_chunk_2.bin`) | [`0x8bE5a2802Aa1a67D59c7dC0990f73b4708f80d0d`](https://etherscan.io/address/0x8bE5a2802Aa1a67D59c7dC0990f73b4708f80d0d#code) | [`0x5d0184c7…`](https://etherscan.io/tx/0x5d0184c7b0a661daaca00410e86897a53f230769ed652452238729590ee80589) | 26,680,100 | `0xe96ef87b5c55d86bebf89703d5b1f1a3add8d67976619d4782cdcac16347a040` |
| Direct-RLE art (`direct_art.bin`) | [`0x2Dae0Ea838DCAE82150268c550dF163a7efF4878`](https://etherscan.io/address/0x2Dae0Ea838DCAE82150268c550dF163a7efF4878#code) | [`0x78ca4b27…`](https://etherscan.io/tx/0x78ca4b2736935bce230db704467e592575810fdd99c3cca91d18a63d9dcaed8f) | 26,680,102 | `0xb84a42d8af1eaf1dd34486c6564d1ef031bfbaed66db251df0ef22ed60de8c57` |

Runtime codehashes of the logic contracts, each equal to a local compile of the same initcode:

| Contract | Runtime codehash |
| --- | --- |
| PackedDescriptorV2 | `0xd1e71e4e3a7c8607b1112b187977dff95883ccb626e2d8dac4fabba7d2a6e1a6` |
| RendererV2 | `0x3f62607a2987aac99751efa26cf2a3516af631b93c4dfdee9fea532aeaeb42b1` |
| RewardsDistributor | `0xba8bcf599ca8acabf1959fbed12a83704dc1ab72a6a0bd9f79dcd929012ddb22` |
| ExpansionPunksOnchainV2 | `0x380b01129a498b606d1552e799baa5865c39bdc2bba8c27b9feadbe7e7ca788e` |

## Reward parameters

| Parameter | Inputs-file value | Onchain value | Match |
| --- | --- | --- | --- |
| Merkle root | `0x725228d7ac8bd99618cdf86401dc7f7ced644391c158662dd49b586194c83f41` | same | Yes |
| Participation total | 12,049,430,118,615,795,684 wei | same | Yes |
| Funding target | 28,115,336,943,436,856,596 wei | same | Yes |
| Funded balance at initialization | 28,115,336,943,436,856,596 wei | same | Yes |
| Base reward per punk | 1,606,590,682,482,106 wei | same | Yes |
| Terminal sweep address | `0xfc722228615A5ab06cBd390D5862305d0C93D9f9` | constructor argument, checked by `VerifyMainnet` | Yes |
| Token address | `0x49e629252049Df49E355C8Bc977c44186D9AF395` | same (`token()`) | Yes |
| Reward clock start | INIT-01 block timestamp | `start()` = 1798146275 (2026-12-24 21:04:35 UTC) | Yes |
| Base and participation rewards close | start + 365 days | 2027-12-24 21:04:35 UTC | Yes |
| Latch window closes, sweep opens | start + 730 days | 2028-12-23 21:04:35 UTC | Yes |

INIT-01 executed at Safe nonce 88 in [`0xf1e7…3ee`](https://etherscan.io/tx/0xf1e7080426e0d96618b40938306069f6619283385caf85597fdb35a8d14a53ee), block 26,702,796: to `0xce5D7f00eB7759C03973b785A9b46ca76B507885`, value 28,115,336,943,436,856,596 wei, data `0xbe13f47c…ca788e`, `safeTxHash` `0x2e519992d65235f63069e95cc4ccc1957d6b3ba3aa6edc337beb5660f7f12952`. That is the hash `VerifyMainnet` printed on 2026-12-22 and again on 2026-12-24 before signing. The Safe held 17.049430119615795684 ETH afterwards. The nonce-87 hash `0xd59572fb…c75f` printed on 2026-12-21 is void: nonce 87 executed the first XIP 24 payment.

## Relationship checks

- [x] Descriptor references the three committed descriptor pointers (codehash-pinned).
- [x] Renderer references the descriptor and the committed art pointer.
- [x] Token references the legacy contract, the renderer and the rewards contract.
- [x] Constructor values match `release/mainnet-inputs.json` at the deploy commit.
- [x] Every runtime codehash matches a local compile of the same initcode, as `VerifyMainnet` reports.
- [x] Rewards contract points back to the token (set by INIT-01).
- [ ] Each INIT-01 signer's own `VerifyMainnet` run printed the `safeTxHash` they signed.

## Verification results

| Check | Result | Evidence |
| --- | --- | --- |
| Source verification | Exact Match on Etherscan and Sourcify for all four logic contracts | Etherscan and Sourcify links above |
| `VerifyMainnet` output before INIT-01 | PASS at block ~26,680,170: all 8 parts at their CREATE2 addresses with code equal to the local compile; wiring, legacy supply, treasury Safe and sweep Safe checked; INIT-01 executed from the Safe on a local fork, then one punk migrated | `release/evidence/verify-mainnet-2026-12-21.txt` |
| Independent verifier runs (who, which RPC) | floar's machine via Alchemy; more TBD during the window | TBD |
| 10,000 descriptor/type records | Byte-identical: each pointer's code is `0x00 ‖ payload` for the committed payload files | `deployment-data/v2/` |
| 10,000 deployed outputs | 6,085 pixel-exact, 3,915 alpha rounding (max Δ 4), 0 structural; max perceptual distance 3/64. All 10,000 mainnet SVGs are byte-identical to the Sepolia renders (sha256 over all in ID order `b547b4ac…f27039`) | `verify/report/REPORT.md` |
| IPFS originals used for the art check | 50 random punks (seed 20261221) downloaded fresh from `gateway.pinata.cloud` are byte-identical to the cached originals | `verify/compare.py` cache, CID `QmaopicL9xSveFUTeuxj4iQDVBKgdg5k3b2iGkHaMzsK6b` |
| Worst-case tokenURI gas | 3,945,725 gas (renderer `tokenURI(13016)`) | `cast estimate` against mainnet |
| Controlled same-ID migration | PASS: #19734 minted to its previous owner on the new contract, 227,880 gas | [`0x385d…a65`](https://etherscan.io/tx/0x385d03540435cb9769dc1b52db474a92946c90a231a12fa3a6183295a3d4ea65), block 26,702,814 |
| Legacy token at dead address | PASS: legacy `ownerOf(19734)` is `0x…dEaD` | Same transaction |
| Automatic base reward | PASS: 1,606,590,682,482,106 wei paid in the migration transaction, nothing pending | `BaseRewardPaid` in the same transaction |
| Participation claim | Not tested on mainnet yet | The test wallet has no allocation |
| Website inventory refresh | TBD (after INIT-01) | TBD |
| Rabby smoke test | TBD (after INIT-01) | TBD |
| MetaMask smoke test | TBD (after INIT-01) | TBD |

## Website launch values

For `docs/website-launch-switch.md`. Set them all together in Netlify, then trigger a rebuild. A local mainnet-stage build against these values reads the live contracts (0 of 10,000 migrated, "Migration is closed") and keeps signing disabled until INIT-01.

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SITE_STAGE` | `mainnet` |
| `NEXT_PUBLIC_MAINNET_MIGRATION_ADDRESS` | `0x49e629252049Df49E355C8Bc977c44186D9AF395` |
| `NEXT_PUBLIC_MAINNET_FROM_BLOCK` | `26680165` (token deployment block) |
| `NEXT_PUBLIC_MAINNET_REWARDS` | `0xce5D7f00eB7759C03973b785A9b46ca76B507885` |
| `NEXT_PUBLIC_MAINNET_RENDERER_ADDRESS` | `0x18d68e939bc89a4eE5Ab33008E830D6798E0C142` |
| `NEXT_PUBLIC_MAINNET_MERKLE_URL` | `https://raw.githubusercontent.com/ExpansionPunks/ExpansionPunksNext/site-v2/.context/data/rewards/output/merkle.json` (resolves; root and 3,016 leaves match) |
| `NEXT_PUBLIC_MAINNET_RPC_URL` | A dedicated Infura endpoint restricted to the official site origin. Set in Netlify, not in this repository |

## Controlled migration

| Field | Value |
| --- | --- |
| Token ID | 19734 |
| Site used | A local copy of the mainnet-stage build, before the production site switched |
| Wallet | `0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6` |
| Approval transaction | [`0x7d3c…b58`](https://etherscan.io/tx/0x7d3c3a24eb532d50335a757288309f0d2cd92160103aff658a5bc9d34e9efb58), block 26,702,812 |
| Migration transaction | [`0x385d…a65`](https://etherscan.io/tx/0x385d03540435cb9769dc1b52db474a92946c90a231a12fa3a6183295a3d4ea65), block 26,702,814 (2026-12-24 21:08:11 UTC) |
| Participation claim | Not eligible |
| Old owner | `0x000000000000000000000000000000000000dEaD` |
| New owner | `0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6` |

## Sign-off

| Role | Address or name | Confirmation | Time |
| --- | --- | --- | --- |
| Deployer | `0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6` | 8/8 transactions succeeded | 2026-12-21 16:56-17:10 UTC |
| INIT-01 signers who ran the verifier | TBD | TBD | TBD |
| Deployment-data reviewer | TBD | TBD | TBD |
| Website reviewer | TBD | TBD | TBD |

Known limitations and security posture: [known-limitations.md](public/known-limitations.md#security-posture). There has been no independent audit.
