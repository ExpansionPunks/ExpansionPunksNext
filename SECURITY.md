# Security Policy

## Supported release

The project is pre-mainnet. The current `main` branch is the only supported code line until a mainnet release is tagged.

## Reporting a vulnerability

Use GitHub Private Vulnerability Reporting for this repository. If that feature is unavailable, contact the maintainers through the established ExpansionPunks governance channel and request a private security contact. Do not open a public issue containing an unpatched vulnerability.

Include:

- affected commit and contract or route;
- impact and realistic attack path;
- minimal reproduction or transaction trace;
- whether funds, migration integrity, artwork, or proof eligibility are affected;
- any suggested mitigation.

Do not test against mainnet or other users' wallets without explicit permission. Local forks and Sepolia are the intended test environments.

## Scope

Highest-priority surfaces are:

- legacy burn and same-ID mint invariants;
- reward accounting, Merkle verification, and lifecycle windows;
- immutable V2 direct-RLE art, packed descriptor data, and runtime-codehash commitments;
- deployment and nonce sequencing;
- wallet transaction construction in `apps/web`.

There is currently no bug bounty and no claim of an independent third-party audit. Automated analysis and internal review evidence are recorded in [the security review](docs/security-review-2026-07-17.md).
