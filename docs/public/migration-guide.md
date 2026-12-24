# xPunksOnchain migration guide

xPunksOnchain moves each legacy ExpansionPunk into a fully onchain contract. It preserves the punk number and permanently sends the legacy token to the Ethereum dead address.

Mainnet migration opened on 24 December 2026. Base and participation rewards close on 24 December 2027 at 21:04:35 UTC; migration itself never closes. Use only https://xpunksonchain.netlify.app.

## Before you begin

- Connect the wallet that owns the legacy xPunk.
- Switch to Ethereum mainnet.
- Keep enough ETH for approval and migration gas.
- Confirm the migration address against the public deployment record.
- Never send a punk or ETH directly to a contract address.

## Migration flow

1. Open the migration page (/migrate) and confirm the expected legacy punk numbers.
2. Approve the migration contract. A collection-wide approval is normally a one-time transaction.
3. Select up to 25 eligible punks.
4. Review the punk numbers, network, contract address, and gas estimate.
5. Submit the migration and wait for confirmation.
6. Confirm that the same punk numbers appear on the new contract.

A batch is atomic: if one selected token cannot migrate, the transaction reverts and none of that batch moves.

## What happens onchain

For each migrated punk:

- the legacy token moves to `0x000000000000000000000000000000000000dEaD`;
- the new contract mints the same token ID to the migrating wallet;
- during the first 12 months, the rewards contract records the migration and attempts the base payment.

Migration does not call the artwork renderer, so rendering cost is not part of migration gas.

## Rewards

### Base reward

The base reward is automatic for punks migrated during the first 12 months. One payment is attempted for the whole batch. If the wallet cannot accept ETH, the amount becomes pending and can be redirected before month 12.

The per-punk amount is fixed when the contract is initialized and never recalculated. It does not grow if other holders never migrate — their share moves to the month-13 pot described below instead. See [rewards and treasury accounting](reward-accounting.md) for the exact formula.

### Participation reward

Eligible wallets have one Merkle allocation. The wallet must migrate at least one punk before claiming and can claim once during the first 12 months.

### Remaining rewards

After month 12, first-year migrators can claim the remaining pot pro rata during months 12 through 24, weighted by punks migrated. After month 24, residue can only move to the immutable destination published at deployment.

Migration itself remains open after reward eligibility closes.

## Frequently asked questions

### Can I migrate more than one punk?

Yes. Batches of up to 25 share transaction and reward-hook overhead, reducing average gas per punk.

### Do I keep the same punk number?

Yes. Token IDs are preserved exactly.

### Can migration be reversed?

No. The transfer to the dead address is permanent.

### Can I migrate after the first year?

Yes, but late migrations receive no base reward and earn no share of the remaining reward pot.

### Can I buy and migrate a legacy punk after launch?

Yes, if it remains unmigrated. Verify its legacy owner and migration status before purchasing.

### Why might my wallet show no punks?

Check the address and network. RPC or event indexing can also lag. Confirm ownership on a block explorer before acting.

### What if the base reward does not arrive?

Migration can succeed even if the ETH push fails. The migration page (/migrate) should show a pending reward that can be redirected before month 12.

### Can an admin recover a mistaken migration?

No. The immutable collection has no owner recovery function.
