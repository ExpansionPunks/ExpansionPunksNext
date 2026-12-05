# Artwork verification status

ExpansionPunks Next is designed so that every token can be independently reconstructed and checked from public source data and immutable contract payloads.

## Current verified candidate

The frozen V2 candidate has passed:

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

## Sepolia V2 rehearsal

The V2 stack is deployed on Sepolia. All four observed SSTORE2 runtime codehashes match the local V2 manifest, contract relationships match the deployment plan, and a controlled holder migrated and rendered four representative tokens, including worst-case punk 13016.

See the [Sepolia deployment report](../sepolia-v2-deployment-2026-07-17.md).

## Mainnet publication gate

Mainnet has not been deployed. Before public migration opens, the project must:

- record the release tag, its `release/mainnet-inputs.json`, and the `deployment-data/v2/manifest.json` commitments;
- read all four immutable pointer codehashes from mainnet;
- verify renderer, descriptor, token, legacy, and rewards relationships (`script/VerifyMainnet.s.sol` checks both of these);
- run the 10,000-token verifier against the deployed RendererV2 at a pinned mainnet block;
- publish machine-readable results and a human-readable summary;
- require zero structural failures before launch.

Until that report exists, public language should say the candidate is verified and mainnet verification is pending. It should not claim that a mainnet collection is already verified or immutable.

## Final report fields

The post-deployment report will record:

| Field | Value |
| --- | --- |
| Release commit | Pending mainnet |
| Renderer address | Pending mainnet |
| Verification block | Pending mainnet |
| Tokens checked | Pending mainnet |
| Pixel mismatches | Pending mainnet |
| Metadata mismatches | Pending mainnet |
| Structural failures | Pending mainnet |
| Worst-case token and gas | Pending mainnet |
| Machine-readable report | Pending mainnet |
| Release inputs and `VerifyMainnet` output | Pending mainnet |
