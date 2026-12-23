# What the license covers

[LICENSE](LICENSE) is the MIT license. It covers the code in this repository: the contracts in `src/`, the scripts, the tests, and the website in `apps/web/`. Every Solidity file carries `SPDX-License-Identifier: MIT`, and so did the original 2021 ExpansionPunks contract.

The copyright line in `LICENSE` reads "ExpansionPunks contributors". That wording is pending confirmation by the project owner.

## Artwork

The MIT license does not cover the artwork. That means the 200 layer images in `layers/`, the punks they compose into, and the art payloads in `deployment-data/`. This repository grants no rights to the artwork. The files are here so that anyone can check the onchain art against the original.

The artwork stays under the terms it was sold with: the ExpansionPunks Inc. NFT Licensing Agreement at <https://expansionpunks.com/license/>. The licensor can amend that page, so the fixed reference is the Internet Archive copy from 19 July 2024: <https://web.archive.org/web/20240719015728/https://expansionpunks.com/license/>. The agreement names ExpansionPunks Inc. as the licensor and gives the NFT holder a non-exclusive license for personal and commercial use. Read the agreement itself for the exact terms. Nothing in this repository changes or adds to them.

Third-party code keeps its own license. solady, OpenZeppelin Contracts, and forge-std are MIT and arrive as submodules under `lib/`.

Hanken Grotesk and IBM Plex Mono are distributed under the [SIL Open Font License 1.1](apps/web/public/fonts/OFL.txt).

## Data

The reward data in `.context/data/rewards/` is a record of public facts: `Transfer` events from Ethereum mainnet and votes from the public Snapshot space `expansiondao.eth`. The outputs list wallet addresses and amounts, because a claim cannot be proved without them. They hold no names, emails, or other personal details.
