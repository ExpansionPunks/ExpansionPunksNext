# Sepolia V2 deployment and website rehearsal - 2026-07-17

> Historical record of the July 2026 Sepolia rehearsal. The mainnet deployment is in [mainnet-deployment-record.md](mainnet-deployment-record.md). Some names here, such as `locked()`, no longer exist in the deployed contracts.

## Result

The immutable V2 stack is live on Sepolia (`11155111`). A controlled wallet completed the holder website flow from legacy inventory through approval, four-token batch migration, onchain rendering, automatic base reward, and Merkle participation claim.

## Contracts

| Component | Address |
| --- | --- |
| Mock legacy ExpansionPunks | [`0x6C00D23a03Fe18e873963f4DCCFD48cAcCbA9Fd7`](https://sepolia.etherscan.io/address/0x6C00D23a03Fe18e873963f4DCCFD48cAcCbA9Fd7) |
| RewardsDistributor | [`0xC1DC3E24914C355dA95b04BA0b1D318c61ab892B`](https://sepolia.etherscan.io/address/0xC1DC3E24914C355dA95b04BA0b1D318c61ab892B) |
| PackedDescriptorV2 | [`0xa329267d430219D4209F9eFCa40d49e221a4f383`](https://sepolia.etherscan.io/address/0xa329267d430219D4209F9eFCa40d49e221a4f383) |
| RendererV2 | [`0xF8d64610215E40F79dee61d352aB1BcC8749E700`](https://sepolia.etherscan.io/address/0xF8d64610215E40F79dee61d352aB1BcC8749E700) |
| ExpansionPunksOnchainV2 | [`0x636BBEf25151500e61bA39A38d1C32DD6eFB3Ed6`](https://sepolia.etherscan.io/address/0x636BBEf25151500e61bA39A38d1C32DD6eFB3Ed6) |

Deployment blocks span `11,293,736` through `11,293,754`.

## Immutable data

| Payload | Pointer | Observed runtime codehash |
| --- | --- | --- |
| Descriptor chunk 0 | `0x67B08784dC58E607d563a5B1F8bab00Fc1Ab3239` | `0xc0ce80b783fbf2d5286e1f5bafe58ca1c39a27c73ffa0b94a133ca084a394687` |
| Descriptor chunk 1 | `0x4B42bb2fA4778B6F1D29b9280Fe7637a55cCdCF1` | `0xaa90a769c785b922a168fed96f1caa5513c73cbabd4b8c1d8917f5f7a4390e9d` |
| Descriptor chunk 2 | `0x8dFd812Cd1da5C547041fEf863b4A2bf8168c1Ed` | `0xe96ef87b5c55d86bebf89703d5b1f1a3add8d67976619d4782cdcac16347a040` |
| Direct-RLE art | `0xFB4B802385f3A65f656D32E0e403b8F6786B1FE6` | `0xb84a42d8af1eaf1dd34486c6564d1ef031bfbaed66db251df0ef22ed60de8c57` |

All four observed hashes match `deployment-data/v2/manifest.json`. `PackedDescriptorV2.locked()` is true. Renderer, token, legacy-contract, and rewards relationships were independently read from Sepolia and match the deployment record.

## Test rewards

- Merkle root: `0xa68e91cf287254eba9e0571d7ed2694c8e55ea95b4f72d656e90fc6f3a473160`
- Participation pool: `0.015 ETH`
- Total distributor funding: `0.1 ETH`
- Base reward per punk: `8,504,252,126,063 wei`
- Controlled E2E allocation: `0.005 ETH`
- Sweep destination: Sepolia dead address; test deployment only.

## Website E2E

Controlled wallet: `0x9A62b75708c3ab96aa52b5a624157FdaCf2248a0`

1. Holder inventory displayed legacy punk IDs `10108`, `13016`, `17111`, and `19994`.
2. The website submitted and confirmed approval transaction [`0x8d4311e346f4301b5d834752d03cff4ba3c7033ba6b7d09d367059fb0f998291`](https://sepolia.etherscan.io/tx/0x8d4311e346f4301b5d834752d03cff4ba3c7033ba6b7d09d367059fb0f998291).
3. The website batch-migrated all four tokens in [`0xb900d65fcbfd2ed9000bd2ff6f81eae1da3e3abab2ea0b1a4e99c2d65b6fb386`](https://sepolia.etherscan.io/tx/0xb900d65fcbfd2ed9000bd2ff6f81eae1da3e3abab2ea0b1a4e99c2d65b6fb386), using 303,428 gas.
4. Each legacy owner became `0x000000000000000000000000000000000000dEaD`; each V2 owner became the controlled wallet.
5. The website displayed all four onchain SVGs as complete 150x150 data-URI images, including worst-case renderer token `13016`.
6. The website displayed `0.000034017008504252 ETH` earned as four automatic base rewards.
7. The website claimed the 0.005 ETH participation allocation in [`0x1d356fa0aa2319a4e7cac0b913f76b499a7112e7ce42ea0d2a4a316a1dd7976a`](https://sepolia.etherscan.io/tx/0x1d356fa0aa2319a4e7cac0b913f76b499a7112e7ce42ea0d2a4a316a1dd7976a), using 63,936 gas.
8. Final website state: four onchain, zero legacy, four migrations recorded, participation claimed, and no browser console errors.


## Gates

- `forge build`: pass.
- Testnet migration/render/reward sweep: 1/1 pass.
- Testnet Merkle proof parity: 1/1 pass.
- Standard Foundry suite: 254/254 pass. Exhaustive sweep/parity tests remain separate unlimited-gas release gates as documented in the mainnet runbook.
- Website ESLint: pass.
- Website TypeScript: pass.
- Website production build: pass, 14 static pages plus dynamic API/verification routes.

## Remaining testnet publication item

Contract source was not submitted to Etherscan because the configured API key is a placeholder. The bytecode, relationships, runtime codehashes, deployment receipts, and behavior are independently verified, but public source verification should still be completed with a valid Etherscan V2 key or Sourcify before this deployment is presented as the public dress rehearsal.

