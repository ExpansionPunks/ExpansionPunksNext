# Public release materials

This directory is the plain-language companion to the technical release evidence.

## Launch materials

- [Migration guide and FAQ](migration-guide.md)
- [Rewards and treasury accounting](reward-accounting.md)
- [Artwork verification status](artwork-verification-status.md)
- [Known limitations and safety notes](known-limitations.md)
- [Launch and support plan](launch-support-plan.md)
- [Public transaction checklist](transaction-checklist.md)
- [Mainnet deployment record template](../templates/mainnet-deployment-record.md)

## Technical evidence

- [Mainnet deployment runbook](../mainnet-deployment-runbook.md), including how to run the verifier yourself
- [Independent verifier](../../script/VerifyMainnet.s.sol), read-only, run with your own RPC
- [Release inputs](../../release/mainnet-inputs.json): salt, Merkle root, reward totals, and sweep Safe
- [Security review](../security-review-2026-07-17.md)
- [Participation reward evidence](../rewards/README.md)
- [Sepolia V2 rehearsal](../sepolia-v2-deployment-2026-07-17.md)
- [Mainnet readiness review](../mainnet-readiness-2026-07-17.md), July 2026. It describes the earlier deploy scripts and is kept as history

Candidate values are not deployment authority. The final record is the tagged `release/mainnet-inputs.json`, the deployed constructor values, the verifier output, the executed INIT-01 Safe transaction, and the onchain receipts.

## XIP 25 programmes

- [Grants programme](grants-programme.md)
- [DAO-owned xPunks raffle](dao-xpunks-raffle.md)
- [CryptoPunk 2321 stewardship pledge](cp2321-stewardship-pledge.md)
