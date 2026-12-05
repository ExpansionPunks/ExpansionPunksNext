# DAO-owned xPunks raffle specification

XIP 25 directs the DAO's approximately 30 xPunks to migrated holders in three monthly draws of 10 punks each. The first draw aligns with the DAO shutdown at the end of the four-week migration support period.

## Approved rules

- Ten DAO-owned xPunks are drawn each month for three months.
- A wallet must hold at least one ExpansionPunks Next token at the draw snapshot.
- Odds are weighted by the number of ExpansionPunks Next tokens held.
- A wallet can win only once across all three draws.
- Winners receive one DAO-owned xPunk.
- Winners, token IDs, evidence, and transfer transactions are public.

## Reproducible draw model

For each draw:

1. Pin an Ethereum block and publish it before randomness is revealed.
2. Read ExpansionPunks Next ownership at that block.
3. Remove wallets that won an earlier draw.
4. Give each remaining wallet one entry per token held.
5. Commit the 10 DAO token IDs available in that draw.
6. Obtain the approved public randomness value.
7. Run a deterministic, open-source selection script.
8. Publish the input ledger, randomness proof, output, and script commit.
9. Transfer the listed prizes and publish transaction hashes.

When a wallet wins, all of its remaining entries are removed before selecting the next winner so no wallet can win twice.

## Draw record

| Draw | Eligibility block | Randomness | Winners | Token IDs | Transfers |
| ---: | ---: | --- | --- | --- | --- |
| 1 | TBD | TBD | TBD | TBD | TBD |
| 2 | TBD | TBD | TBD | TBD | TBD |
| 3 | TBD | TBD | TBD | TBD | TBD |

## Decisions still required

- [ ] Confirm the exact DAO-owned token inventory after NFTX withdrawal.
- [ ] Choose the public randomness source and fallback.
- [ ] Decide how token IDs are paired with winners.
- [ ] Set snapshot and draw times.
- [ ] Decide whether contracts, exchanges, and custody wallets are eligible.
- [ ] Publish the deterministic script and test vectors.
- [ ] Approve the wallet that holds and transfers raffle tokens.
