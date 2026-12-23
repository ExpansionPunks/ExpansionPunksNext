"""Phase 3b: turn points into integer-wei ETH allocations.

Two shaping levers (from research; configured in rubric.json "allocation"):
  transform  - reshape each wallet's points before the proportional split:
               'linear' (proportional), 'sqrt', or 'power' (points**power).
               Sub-linear transforms flatten the heavy tail so the most engaged
               wallet gets a few-x the median, not 100x -- the whole point of a
               participation pool that isn't just the base reward again.
  min_payout - prune wallets whose payout would fall below this ETH floor and
               redistribute their share to the rest (iterated to convergence),
               so we don't mail claims worth less than the gas to claim them.

All arithmetic on the final split is integer-wei (points scaled to ints first),
so sum(allocations) == POOL_WEI exactly and runs are deterministic.

Output: .context/data/rewards/output/allocations.json + claims.csv
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import config  # noqa: E402
import common  # noqa: E402

POINT_SCALE = 10 ** 9  # shaped weights -> integers for exact integer split


def shape(points, transform, power):
    if points <= 0:
        return 0.0
    if transform == "sqrt":
        return math.sqrt(points)
    if transform == "power":
        return points ** power
    return float(points)  # linear


def _split(active, weight_of, pool_wei):
    """Integer-wei proportional split of pool by weight; remainder to top wallet."""
    iw = {w: int(round(weight_of[w] * POINT_SCALE)) for w in active}
    tot = sum(iw.values())
    if tot <= 0:
        return {w: 0 for w in active}
    alloc = {w: pool_wei * iw[w] // tot for w in active}
    remainder = pool_wei - sum(alloc.values())
    if remainder > 0:
        top = max(active, key=lambda w: (iw[w], w))
        alloc[top] += remainder
    return alloc


def allocate(points_by_wallet, pool_wei, transform="linear", power=0.5, floor_wei=0):
    active = sorted((w for w, p in points_by_wallet.items() if p > 0),
                    key=lambda w: (-points_by_wallet[w], w))
    pruned = []
    while True:
        weight = {w: shape(points_by_wallet[w], transform, power) for w in active}
        alloc = _split(active, weight, pool_wei)
        if floor_wei <= 0:
            break
        below = [w for w in active if alloc[w] < floor_wei]
        if not below or len(below) >= len(active):
            break
        pruned.extend(below)
        below_set = set(below)
        active = [w for w in active if w not in below_set]
    return alloc, {"pruned": pruned, "active": len(active),
                   "transform": transform, "power": power}


def main():
    config.ensure_dirs()
    scored = common.read_json(config.SCORES_JSON)
    if scored is None:
        sys.exit("ERROR: no scores.json -- run score.py first.")
    rubric = common.read_json(config.RUBRIC_JSON) or {}
    ac = rubric.get("allocation", {})
    transform = ac.get("transform", "linear")
    power = ac.get("power", 0.5)
    floor_wei = int(round(ac.get("min_payout_eth", 0.0) * 1e18))

    points = {w: s["points"] for w, s in scored["scores"].items() if s["points"] > 0}
    if not points:
        sys.exit("ERROR: no wallets with positive points.")

    alloc, meta = allocate(points, config.POOL_WEI, transform, power, floor_wei)
    total = sum(alloc.values())
    assert total == config.POOL_WEI, f"allocation mismatch: {total} != {config.POOL_WEI}"

    nonzero = {w: v for w, v in alloc.items() if v > 0}
    out = {
        "poolWei": str(config.POOL_WEI),
        "transform": transform,
        "power": power if transform == "power" else None,
        "minPayoutEth": ac.get("min_payout_eth", 0.0),
        "walletCount": len(nonzero),
        "prunedBelowFloor": len(meta["pruned"]),
        "allocations": {w: str(v) for w, v in sorted(
            nonzero.items(), key=lambda kv: kv[1], reverse=True)},
    }
    common.write_json(config.ALLOCATIONS_JSON, out)

    rows = ["address,amountWei,amountEth"]
    for w, v in sorted(nonzero.items(), key=lambda kv: kv[1], reverse=True):
        rows.append(f"{w},{v},{v / 1e18:.18f}")
    with open(config.CLAIMS_CSV, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(rows) + "\n")

    print(f"  transform={transform}"
          + (f" (power {power})" if transform == "power" else "")
          + f", floor={ac.get('min_payout_eth', 0.0)} ETH")
    print(f"  allocated {config.POOL_WEI / 1e18:.4f} ETH to {len(nonzero)} wallets "
          f"({len(meta['pruned'])} pruned below floor)")
    print(f"  sum check: {total} == pool OK")
    print(f"  wrote {config.ALLOCATIONS_JSON} + {config.CLAIMS_CSV}")


if __name__ == "__main__":
    main()
