"""Finalize the selected Balanced participation rubric into exact-wei claims."""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import allocate
import common
import config
import score


def split_component(points, amount_wei):
    active = sorted(points)
    weights = {wallet: math.sqrt(value) for wallet, value in points.items() if value > 0}
    return allocate._split(active, weights, amount_wei) if active else {}


def apply_floor(combined, pool_wei, floor_wei):
    active = sorted(combined)
    pruned = []
    while active:
        allocations = allocate._split(active, combined, pool_wei)
        below = [wallet for wallet in active if allocations[wallet] < floor_wei]
        if not below or len(below) == len(active):
            return allocations, pruned
        pruned.extend(below)
        rejected = set(below)
        active = [wallet for wallet in active if wallet not in rejected]
    raise SystemExit("ERROR: payout floor removed every recipient.")


def main():
    config.ensure_dirs()
    rubric = common.read_json(config.FINAL_RUBRIC_JSON)
    metrics = common.read_json(config.WALLET_METRICS_JSON)
    cursor = common.read_json(config.CURSOR_JSON)
    if not rubric or not metrics or not cursor:
        raise SystemExit("ERROR: final rubric, wallet metrics, and cursor are required.")
    if rubric["model"] != "balanced-components":
        raise SystemExit("ERROR: unsupported final rubric model.")
    if config.PROVISIONAL:
        print(f"  PROVISIONAL: snapshot {cursor['snapshot_block']}, pool {config.POOL_WEI} wei "
              f"(rubric pins {rubric['snapshotBlock']} / {rubric['poolWei']})")
    else:
        if cursor["snapshot_block"] != rubric["snapshotBlock"]:
            raise SystemExit("ERROR: reward snapshot does not match the rubric cutoff.")
        if int(rubric["poolWei"]) != config.POOL_WEI:
            raise SystemExit("ERROR: rubric pool does not match config.POOL_WEI.")
    snapshot_block = cursor["snapshot_block"]

    exclusions_data = common.read_json(config.FINAL_EXCLUSIONS_JSON, default={"exclusions": []})
    unresolved = [item["address"] for item in exclusions_data["exclusions"]
                  if item["address"].startswith("TODO_RESOLVE")]
    if unresolved:
        raise SystemExit("ERROR: unresolved reward exclusions: " + ", ".join(unresolved))
    exclusions = {common.norm_addr(item["address"]) for item in exclusions_data["exclusions"]}

    min_history = rubric["eligibility"]["minHistoryDays"]
    loyalty_rules = rubric["loyaltyRules"]
    governance_rules = rubric["governanceRules"]
    min_overlap_hold = rubric["overlap"]["minLongestHoldDays"]
    scored = {}

    for wallet, record in metrics.items():
        if wallet in exclusions or record.get("historySpanDays", 0) < min_history:
            continue
        loyalty = sum(score.eval_rule(record, rule) for rule in loyalty_rules)
        governance = sum(score.eval_rule(record, rule) for rule in governance_rules)
        if loyalty <= 0 and governance <= 0:
            continue
        overlap = (
            math.sqrt(loyalty * governance)
            if loyalty > 0
            and governance > 0
            and record.get("longestSingleHoldDays", 0) >= min_overlap_hold
            else 0.0
        )
        scored[wallet] = {
            "components": {
                "loyalty": round(loyalty, 6),
                "governance": round(governance, 6),
                "overlap": round(overlap, 6),
            }
        }

    shares = rubric["allocation"]["componentSharesBps"]
    if sum(shares.values()) != 10000:
        raise SystemExit("ERROR: component shares must sum to 10,000 bps.")

    component_allocations = {}
    assigned = 0
    names = list(shares)
    for index, name in enumerate(names):
        budget = (
            config.POOL_WEI - assigned
            if index == len(names) - 1
            else config.POOL_WEI * shares[name] // 10000
        )
        assigned += budget
        points = {
            wallet: row["components"][name]
            for wallet, row in scored.items()
            if row["components"][name] > 0
        }
        component_allocations[name] = split_component(points, budget)

    combined = {}
    for allocations in component_allocations.values():
        for wallet, amount in allocations.items():
            combined[wallet] = combined.get(wallet, 0) + amount

    floor_wei = int(rubric["allocation"]["minPayoutWei"])
    final, pruned = apply_floor(combined, config.POOL_WEI, floor_wei)
    assert sum(final.values()) == config.POOL_WEI

    ranked = dict(sorted(scored.items(), key=lambda item: (
        -final.get(item[0], 0), item[0]
    )))
    scores_out = {
        "rubricVersion": rubric["version"],
        "model": rubric["model"],
        "snapshotBlock": snapshot_block,
        "cohortSizeBeforeFloor": len(scored),
        "recipientCount": len(final),
        "scores": ranked,
    }
    common.write_json(config.SCORES_JSON, scores_out)

    ordered = dict(sorted(final.items(), key=lambda item: (-item[1], item[0])))
    allocations_out = {
        "rubricVersion": rubric["version"],
        "snapshotBlock": snapshot_block,
        "poolWei": str(config.POOL_WEI),
        "transform": rubric["allocation"]["transform"],
        "minPayoutWei": str(floor_wei),
        "componentSharesBps": shares,
        "walletCount": len(ordered),
        "prunedBelowFloor": len(pruned),
        "allocations": {wallet: str(amount) for wallet, amount in ordered.items()},
    }
    common.write_json(config.ALLOCATIONS_JSON, allocations_out)

    rows = ["address,amountWei,amountEth"]
    rows.extend(
        f"{wallet},{amount},{amount / 1e18:.18f}"
        for wallet, amount in ordered.items()
    )
    with open(config.CLAIMS_CSV, "w", encoding="utf-8", newline="\n") as handle:
        handle.write("\n".join(rows) + "\n")

    values = list(ordered.values())
    print(f"  rubric: {rubric['name']} v{rubric['version']}")
    print(f"  snapshot: {snapshot_block}")
    print(f"  recipients: {len(ordered)} ({len(pruned)} below-floor wallets removed)")
    print(f"  payout range: {min(values) / 1e18:.6f} - {max(values) / 1e18:.6f} ETH")
    print(f"  sum check: {sum(values)} == {config.POOL_WEI} OK")
    print(f"  wrote {config.SCORES_JSON} + {config.ALLOCATIONS_JSON} + {config.CLAIMS_CSV}")


if __name__ == "__main__":
    main()
