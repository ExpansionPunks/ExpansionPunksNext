"""Phase 3a: apply the additive-points participation rubric to wallet metrics.

Config-driven (config/rubric.json, model "additive-points"). Each rule awards
points to a wallet:
  flat      -> `points` if the field meets op/value (op "truthy" = field != 0)
  per_unit  -> field * points_per, clipped at `cap`
  scaled    -> field * points_per (field already on a 0..1 scale, e.g. voteRate)

Points sum per wallet; allocate.py splits the pool proportionally. Every value is
a knob in rubric.json -- tune and re-run, no code change. Excluded wallets are
dropped; a wallet must clear eligibility.min_points to be in the cohort.

Output: .context/data/rewards/output/scores.json
"""

import os
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(__file__))
import config  # noqa: E402
import common  # noqa: E402

_OPS = {
    ">":  lambda a, b: a > b,
    ">=": lambda a, b: a >= b,
    "<":  lambda a, b: a < b,
    "<=": lambda a, b: a <= b,
    "==": lambda a, b: a == b,
}


def load_exclusions():
    data = common.read_json(config.EXCLUSIONS_JSON, default={"exclusions": []})
    addrs, unresolved = set(), []
    for e in data["exclusions"]:
        a = e["address"]
        if a.startswith("TODO_RESOLVE"):
            unresolved.append(a)
            continue
        addrs.add(common.norm_addr(a))
    if unresolved:
        print(f"  WARN: {len(unresolved)} unresolved exclusion(s) {unresolved} "
              "-- resolve before the production run", file=sys.stderr)
    return addrs


def metric_value(rec, field):
    v = rec.get(field, 0)
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    return float(v) if v is not None else 0.0


def eval_rule(rec, rule):
    v = metric_value(rec, rule.get("field"))
    t = rule["type"]
    if t == "flat":
        op = rule.get("op", "truthy")
        cond = (v != 0) if op == "truthy" else _OPS[op](v, rule["value"])
        return float(rule["points"]) if cond else 0.0
    if t == "per_unit":
        pts = v * rule["points_per"]
        cap = rule.get("cap")
        return float(min(pts, cap)) if cap is not None else float(pts)
    if t == "scaled":
        return float(v * rule["points_per"])
    raise ValueError(f"unknown rule type: {t}")


def score_wallet(rec, rules):
    by_rule, by_cat = {}, defaultdict(float)
    total = 0.0
    for rule in rules:
        pts = eval_rule(rec, rule)
        if pts:
            by_rule[rule["id"]] = round(pts, 4)
        by_cat[rule.get("category", "other")] += pts
        total += pts
    return total, by_rule, {k: round(v, 4) for k, v in by_cat.items()}


def eval_multipliers(rec, multipliers):
    """Product of factors for every multiplier whose `when` conditions all hold."""
    factor, applied = 1.0, []
    for m in multipliers or []:
        if all(_OPS[c["op"]](metric_value(rec, c["field"]), c["value"])
               for c in m["when"]):
            factor *= m["factor"]
            applied.append(m["id"])
    return factor, applied


def main():
    config.ensure_dirs()
    metrics = common.read_json(config.WALLET_METRICS_JSON)
    if metrics is None:
        sys.exit("ERROR: no wallet-metrics.json -- run build_wallet_metrics.py first.")
    rubric = common.read_json(config.RUBRIC_JSON)
    if rubric is None:
        sys.exit(f"ERROR: no rubric.json at {config.RUBRIC_JSON}.")
    if rubric.get("model") != "additive-points":
        sys.exit(f"ERROR: rubric model '{rubric.get('model')}' not supported.")
    rules = rubric["rules"]
    multipliers = rubric.get("multipliers", [])
    exclusions = load_exclusions()
    elig = rubric.get("eligibility", {})
    min_points = elig.get("min_points", 1)
    min_history = elig.get("min_history_days", 0)

    scored = {}
    cat_totals = defaultdict(float)
    dropped_jit = 0
    for w, rec in metrics.items():
        if w in exclusions:
            continue
        if min_history > 0 and metric_value(rec, "historySpanDays") < min_history:
            dropped_jit += 1
            continue
        base, by_rule, by_cat = score_wallet(rec, rules)
        factor, applied = eval_multipliers(rec, multipliers)
        total = base * factor
        if total < min_points:
            continue
        scored[w] = {
            "points": round(total, 4),
            "basePoints": round(base, 4),
            "multiplier": round(factor, 4),
            "multipliersApplied": applied,
            "rules": by_rule,
            "categories": by_cat,
        }
        for k, v in by_cat.items():
            cat_totals[k] += v

    ranked = dict(sorted(scored.items(), key=lambda kv: kv[1]["points"], reverse=True))
    pool_total = sum(cat_totals.values()) or 1.0
    cat_share = {k: round(100.0 * v / pool_total, 1) for k, v in cat_totals.items()}

    out = {
        "rubricVersion": rubric.get("version"),
        "model": rubric["model"],
        "cohortSize": len(ranked),
        "categoryShareOfPool": cat_share,
        "scores": ranked,
    }
    common.write_json(config.SCORES_JSON, out)

    n_mult = sum(1 for s in ranked.values() if s["multiplier"] != 1.0)
    print(f"  scored {len(ranked)} wallets "
          f"({len(exclusions)} excluded, {dropped_jit} dropped as just-in-time), "
          f"total points={pool_total:,.0f}")
    print(f"  intersection multiplier applied to {n_mult} wallets")
    print(f"  category share of pool (base points): " +
          ", ".join(f"{k} {cat_share[k]}%" for k in sorted(cat_share)))
    for w, s in list(ranked.items())[:6]:
        cats = " ".join(f"{k[:4]}={int(v)}" for k, v in sorted(s["categories"].items()) if v)
        mx = f" x{s['multiplier']}" if s["multiplier"] != 1.0 else ""
        print(f"    {w[:10]} pts={s['points']:>7.0f}{mx}  {cats}")
    print(f"  wrote {config.SCORES_JSON}")


if __name__ == "__main__":
    main()
