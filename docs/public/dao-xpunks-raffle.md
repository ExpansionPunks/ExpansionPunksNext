# DAO-owned xPunks raffle specification

XIP 25 directs the DAO's xPunks to migrated holders in three monthly draws. The DAO holds 46 (40 recovered from NFTX plus 6 it already held), and all 46 are raffled so the Safe keeps none. The first draw aligns with the DAO shutdown at the end of the four-week migration support period.

## Approved rules

- All 46 DAO-owned xPunks are drawn over three months: 16 in the first draw, 15 in each of the other two.
- A wallet must hold at least one token on the new onchain contract at the draw snapshot.
- Odds are weighted by the number of new-contract tokens held.
- A wallet can win only once across all three draws.
- Winners receive one DAO-owned xPunk.
- Winners, token IDs, evidence, and transfer transactions are public.

## Reproducible draw model

For each draw:

1. Pin an Ethereum block and publish it before randomness is revealed.
2. Read new-contract ownership at that block.
3. Remove wallets that won an earlier draw.
4. Give each remaining wallet one entry per token held.
5. Commit the DAO token IDs for that draw (16, 15 or 15).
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

- [x] Confirm the exact DAO-owned token inventory after NFTX withdrawal: 46, all raffled.
- [ ] Choose the public randomness source and fallback.
- [ ] Decide how token IDs are paired with winners.
- [ ] Set snapshot and draw times.
- [ ] Decide whether contracts, exchanges, and custody wallets are eligible.
- [ ] Publish the deterministic script and test vectors.
- [ ] Approve the wallet that holds and transfers raffle tokens.
