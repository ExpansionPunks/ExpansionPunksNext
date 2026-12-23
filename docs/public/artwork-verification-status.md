# Artwork verification status

xPunksOnchain is designed so that every token can be independently reconstructed and checked from public source data and immutable contract payloads.

## Pre-deployment checks

Before deployment, the frozen V2 build passed:

- 10,000 of 10,000 local compositions against canonical IPFS images;
- both 24x24 source comparison and 504x504 marketplace-style comparison;
- 10,000 of 10,000 packed token descriptor and type records against validated fixtures;
- 10,000 of 10,000 V2 renders without a revert;
- 10,000 of 10,000 V2 tokenURI outputs byte-exact against the validated V1 renderer;
- runtime-codehash commitments for the direct-RLE artwork blob and three descriptor blobs.

The measured worst-case V2 tokenURI is punk 13016 at 3,894,824 gas, below the 4.2 million release ceiling.

## What is being compared

The verification chain covers:

1. canonical 24x24 composition pixels;
2. the currently published 504x504 images;
3. token-to-trait and token-type records;
4. generated direct-RLE artwork and packed descriptor blobs;
5. renderer output and token metadata;
6. deployed SSTORE2 runtime bytecode and committed codehashes.

This two-sided comparison detects missing traits, incorrect ordering, palette errors, alpha-compositing errors, descriptor drift, and deployment-data mutation.

## Mainnet result (2026-12-21)

All 10,000 punks were read from the deployed RendererV2 (`0x18d68e939bc89a4eE5Ab33008E830D6798E0C142`) and compared against the original IPFS images.

| Field | Value |
| --- | --- |
| Tokens checked | 10,000 |
| Pixel-exact | 6,085 |
| Alpha rounding only (max delta 4 per channel) | 3,915 |
| Structural failures | 0 |
| Largest perceptual distance | 3 of 64 (5 or less counts as the same image) |
| Worst-case tokenURI gas | 3,945,725 (punk 13016, `cast estimate` against mainnet) |
| Pointer codehashes | All four equal `0x00 ‖ payload` for the committed files in `deployment-data/v2/` |
| Report | [verify/report/REPORT.md](../../verify/report/REPORT.md) |
| Deployment record | [mainnet-deployment-record.md](../mainnet-deployment-record.md) |

The mainnet SVGs are byte-identical to the earlier [Sepolia rehearsal](../sepolia-v2-deployment-2026-07-17.md) renders.
