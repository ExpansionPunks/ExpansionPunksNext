# ExpansionDAO treasury transaction ledger

This ledger records the public Safe actions that prepare and fund the new onchain ExpansionPunks contracts. Amounts
are decoded from executed transactions and checked against pinned post-execution state.

| ID | Safe nonce | Ethereum transaction | Safe transaction hash | Block | Result |
| --- | ---: | --- | --- | ---: | --- |
| GOV-01 | 82 | [`0x9141…731`](https://etherscan.io/tx/0x9141fc5cf6b25e0c139f6132dd595cf0d2b752306853b85860c5ee5c04bb8731) | `0xc49678e2df2f73a1385bf2088f0ef0eff5325e72360657e4c3f2b2ff1b8979ad` | 26,112,617 | Added two owners and established the 3-of-10 threshold. |
| GOV-02 | 83 | [`0xf41c…d39`](https://etherscan.io/tx/0xf41c8b84ec295aa150570e3ec91eb3294b992c060ae6124695d88a1cc0aa5d39) | `0xbf9471b5450a5a82c82430e822d0fe4e121c11332248c2ca6bcd9a74e71bf2cc` | 26,286,140 | Disabled the Allowance Module. No module or guard remains. |
| NFT-01 | 84 | [`0x8fce…1c1`](https://etherscan.io/tx/0x8fce6dc995cc53fb95653191fe58da053cda9e70986823f3d2bf5cc20fb631c1) | `0xe8659724ce54b2c14d130e1b072a9e6ca3da62ee3068e45e5484d79fa7e6f226` | 26,322,089 | Withdrew BLURPOOL, redeemed the NFTX position into 40 xPunks, and sold the XPUNK remainder. |
| CON-01/02 | 85 | [`0xfb9a…971`](https://etherscan.io/tx/0xfb9a0c32162184d27de730529b2aecf162c56f78fc6ac12e24990fb383276971) | `0x42c0ca784faeabee8bea818802c16022d9804e67d895a3852d5c09cff58cb985` | 26,357,881 | Approved and signed a CoW order for all `26,684.644243 USDC`; settlement returned `11.903233037230990880 WETH`. |
| CON-03 | 86 | [`0xf9dd…f1d`](https://etherscan.io/tx/0xf9dda84b899cf41ae119ae8d64952751ce81b640f4531c65d4bfefeec1427f1d) | `0x6037c5518dd32410bd93b150ffc5b20bad997f0c267f87715c5a3bfce4d4f134` | 26,357,918 | Unwrapped all `34.482207092106346848 WETH`; final ETH balance `50.164767062052652280`. |
| CON-04 | none | Skipped | n/a | n/a | Not executed. The Safe holds 0 USDC and will not hold USDC again, and the relayer can only move tokens against an order the Safe itself signs, so the residual allowance exposes nothing. |
| PAY-01 | 87 | [`0x1288…550`](https://etherscan.io/tx/0x12882220fca1c37e98a0f71329db104ad7b5243a093d9a14eb1e517dbf322550) | `0x41df7347862e0f67f6bde8c42b4660804113600ecc02c250655e16f4f5673169` | 26,684,733 | First XIP 24 milestone: 5 ETH to floar.eth (`0x6D8dEC3fD68D94a7189A98346EA52B4D32e00012`). Safe balance after: `45.164767062052652280 ETH`. |
| INIT-01 | 88 | [`0xf1e7…3ee`](https://etherscan.io/tx/0xf1e7080426e0d96618b40938306069f6619283385caf85597fdb35a8d14a53ee) | `0x2e519992d65235f63069e95cc4ccc1957d6b3ba3aa6edc337beb5660f7f12952` | 26,702,796 | Funded the RewardsDistributor with `28.115336943436856596 ETH` and opened migration. Safe balance after: `17.049430119615795684 ETH`. |

The authoritative allocation is recorded in [the final treasury snapshot](../treasury-snapshot-final.md).
