# Mainnet launch and support plan

This covers the public opening and the four-week hands-on support period approved under XIP 24.

## Launch conditions

Migration stays closed until:

- the release tag and its `release/mainnet-inputs.json` are frozen;
- treasury and rewards are signed off;
- contracts are deployed and show "Exact Match" on Etherscan;
- `script/VerifyMainnet.s.sol` confirms that pointers, constructors, and runtime codehashes match, and the 72-hour public verification window has passed before INIT-01;
- the deployed renderer passes all 10,000 tokens at a pinned block;
- one controlled mainnet migration and reward flow succeeds;
- Rabby and MetaMask production smoke tests pass;
- deployment, rewards, security posture, and limitations are public.

## Launch sequence

1. Publish the official domain, addresses, deployment record, and scam warning.
2. Open the holder page read-only and confirm inventory health.
3. Complete the controlled migration and final smoke test.
4. Enable public migration.
5. Announce one canonical link through established channels.
6. Start four weeks of hands-on support and record the first 5 ETH milestone.

## Hands-on support

For four weeks the developer will be present in the official Discord support channel and actively handle:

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
| Official domain | TBD |
| Official support channel | TBD |
| Status channel | TBD |
| Support end | Four weeks after launch |
| Deployment record | TBD |
| Artwork report | TBD |
| Security report | TBD |
