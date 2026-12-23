# Mainnet launch and support plan

This covers the public opening and the four-week hands-on support period approved under XIP 24.

## Launch conditions

Before the treasury authorizes INIT-01, confirm the following.

- the release tag and its `release/mainnet-inputs.json` are frozen;
- treasury and rewards are signed off;
- contracts are deployed and show "Exact Match" on Etherscan;
- `script/VerifyMainnet.s.sol` confirms that pointers, constructors, and runtime codehashes match. Wait at least 72 hours after publishing the verification evidence before collecting INIT-01 signatures.
- the deployed renderer passes all 10,000 tokens at a pinned block;
- the fork rehearsal passes, including migration and reward accounting.
- deployment, rewards, security posture, and limitations are public.

## Launch sequence

1. Publish the official domain, addresses, deployment record, verifier output and scam warning. Record the first 5 ETH milestone separately under [PAY-01](transaction-checklist.md#pay-01--first-xip-24-milestone).
2. Show the planned opening time as a target. If the time passes before initialization, keep the site in the waiting state.
3. Execute INIT-01 after the checks above. This transaction opens migration onchain immediately and starts the reward clock at its block timestamp.
4. Confirm the receipt and onchain state. Switch the production site to mainnet stage straight away, without announcing it.
5. Complete one controlled migration through the production site and test rewards, then check Rabby and MetaMask. Direct contract access is already possible during these checks.
6. After the checks pass, announce one canonical link through established channels and start four weeks of hands-on support.

## Hands-on support

For four weeks I'll be in the official Discord support channel as part of the XIP 24 work. This is best-effort help, not a guarantee, and I'll actively handle:

- wallet and network troubleshooting;
- missing or stale inventory;
- approval and migration diagnosis;
- pending base rewards and participation claims;
- website bugs and RPC/indexing mitigations;
- confirmed-incident updates.

Support cannot reverse transactions, change immutable contracts, recover wallets, control extensions, or guarantee marketplace refresh times.

## Incident communication

Each confirmed incident should state its time, impact, whether holders should pause, supporting onchain evidence, mitigation, release version, and resolution. A website pause cannot disable direct contract calls and must say so.

## End of support

At four weeks:

- publish the support summary and migration statistics;
- pay the second 5 ETH milestone;
- execute DAO Safe shutdown steps;
- conduct the first DAO-owned xPunks raffle;
- begin or confirm grants and CP #2321 stewardship.

Migration and the first-year reward window continue.

## Publication placeholders

| Item | Final value |
| --- | --- |
| Public launch time | TBD |
| Official domain | https://xpunksonchain.netlify.app |
| Official support channel | [🪬│migration-support](https://discord.com/channels/864147158777462854/1585361818518425701) on the ExpansionPunks Discord |
| Status channel | Discord announcements and [@xPunks_Onchain](https://x.com/xPunks_Onchain) on X |
| Support end | Four weeks after launch |
| Deployment record | [mainnet-deployment-record.md](../mainnet-deployment-record.md) |
| Artwork report | [artwork-verification-status.md](artwork-verification-status.md) |
| Security posture | [Known limitations: security posture](known-limitations.md#security-posture) |
