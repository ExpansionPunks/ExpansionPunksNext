# ExpansionPunks Next mainnet deployment record

> Template. Do not publish as complete until every value is independently read from Ethereum mainnet.

## Release identity

| Field | Value |
| --- | --- |
| Release tag | TBD |
| Git commit | TBD |
| `release/mainnet-inputs.json` SHA-256 | TBD |
| Salt preimage and salt | TBD |
| Deployment-data manifest SHA-256 | TBD |
| Deployer | `0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6` |
| CREATE2 factory | `0x4e59b44847b379578588920cA78FbF26c0B4956C` |
| Treasury Safe | `0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c` (3-of-10) |
| Selected sweep Safe | `0xfc722228615A5ab06cBd390D5862305d0C93D9f9` (2 of 4, owners in `release/mainnet-inputs.json`, pending release verification) |
| Allowance Module removal (GOV-02) | TBD |
| Dry-run output published | TBD |
| Deployment start block | TBD |
| Verification window opened and closed | TBD (at least 72 hours) |
| Verification block | TBD |
| Public launch time | TBD |

## Contracts

All four are created by the CREATE2 factory, so Etherscan lists the factory as the creator. Source verification must read "Exact Match". "Similar Match" fails.

| Component | Address | Transaction | Block | Source verification |
| --- | --- | --- | ---: | --- |
| RewardsDistributor | TBD | TBD | TBD | TBD |
| PackedDescriptorV2 | TBD | TBD | TBD | TBD |
| RendererV2 | TBD | TBD | TBD | TBD |
| ExpansionPunksOnchainV2 | TBD | TBD | TBD | TBD |

Legacy contract: `0x0d0167a823c6619d430b1a96ad85b888bcf97c37`.

## Immutable data pointers

| Payload | Pointer | Expected codehash | Observed codehash | Match |
| --- | --- | --- | --- | --- |
| Descriptor chunk 0 | TBD | TBD | TBD | TBD |
| Descriptor chunk 1 | TBD | TBD | TBD | TBD |
| Descriptor chunk 2 | TBD | TBD | TBD | TBD |
| Direct-RLE art | TBD | TBD | TBD | TBD |

## Reward parameters

| Parameter | Inputs-file value | Onchain value | Match |
| --- | --- | --- | --- |
| Merkle root | TBD | TBD | TBD |
| Participation total | TBD | TBD | TBD |
| Funding target | TBD | TBD | TBD |
| Funded balance at initialization | TBD | TBD | TBD |
| Base reward per punk | TBD | TBD | TBD |
| Terminal sweep address | TBD | TBD | TBD |
| Token address | TBD | TBD | TBD |
| Reward clock start | TBD | TBD | TBD |

INIT-01 Safe transaction, Safe nonce, and `safeTxHash`: TBD.

## Relationship checks

- [ ] Descriptor is locked and references all committed descriptor pointers.
- [ ] Renderer references the descriptor and committed art pointer.
- [ ] Token references legacy, renderer, and rewards contracts.
- [ ] Rewards contract points back to the token.
- [ ] Constructor values match `release/mainnet-inputs.json` at the release tag.
- [ ] Every runtime codehash matches a local compile of the same initcode, as `VerifyMainnet` reports.
- [ ] Each INIT-01 signer's own `VerifyMainnet` run printed the `safeTxHash` they signed.

## Verification results

| Check | Result | Evidence |
| --- | --- | --- |
| Source verification | TBD | TBD |
| `VerifyMainnet` output before INIT-01 | TBD | TBD |
| Independent verifier runs (who, which RPC) | TBD | TBD |
| 10,000 descriptor/type records | TBD | TBD |
| 10,000 deployed outputs | TBD | TBD |
| Worst-case tokenURI gas | TBD | TBD |
| Controlled same-ID migration | TBD | TBD |
| Legacy token at dead address | TBD | TBD |
| Automatic base reward | TBD | TBD |
| Participation claim | TBD | TBD |
| Website inventory refresh | TBD | TBD |
| Rabby smoke test | TBD | TBD |
| MetaMask smoke test | TBD | TBD |

## Controlled migration

| Field | Value |
| --- | --- |
| Token ID | TBD |
| Wallet | TBD |
| Approval transaction | TBD |
| Migration transaction | TBD |
| Participation claim | TBD or not eligible |
| Old owner | `0x000000000000000000000000000000000000dEaD` |
| New owner | TBD |

## Sign-off

| Role | Address or name | Confirmation | Time |
| --- | --- | --- | --- |
| Deployer | `0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6` | TBD | TBD |
| INIT-01 signers who ran the verifier | TBD | TBD | TBD |
| Deployment-data reviewer | TBD | TBD | TBD |
| Website reviewer | TBD | TBD | TBD |

Link the known limitations and accepted security posture before launch.
