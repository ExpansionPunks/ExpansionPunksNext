"""Phase 2.5: exploratory distribution report (the gate before locking weights).

Reads wallet-metrics.json and writes a human-readable markdown report to
.context/findings/ so we can see the real distributions, whale concentration, and
voter/holder overlap, and review candidate winners under the draft rubric BEFORE
committing to scoring weights.

Usage: python scripts/rewards/explore_metrics.py
"""

import datetime
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import config  # noqa: E402
import common  # noqa: E402

FINDINGS_DIR = os.path.join(config.REPO_ROOT, ".context", "findings")


def pctiles(values, ps=(50, 75, 90, 95, 99, 100)):
    if not values:
        return {p: 0 for p in ps}
    s = sorted(values)
    out = {}
    for p in ps:
        if p >= 100:
            out[p] = s[-1]
        else:
            idx = min(len(s) - 1, int(p / 100.0 * len(s)))
            out[p] = s[idx]
    return out


def fmt_row(label, pc):
    return (f"| {label} | "
            + " | ".join(f"{pc[p]:,.0f}" if isinstance(pc[p], (int, float))
                         and pc[p] == pc[p] else str(pc[p])
                         for p in (50, 75, 90, 95, 99, 100)) + " |")


def histogram(values, bins, labels):
    counts = [0] * (len(bins) + 1)
    for v in values:
        placed = False
        for i, b in enumerate(bins):
            if v <= b:
                counts[i] += 1
                placed = True
                break
        if not placed:
            counts[-1] += 1
    lines = []
    total = max(1, len(values))
    for lab, c in zip(labels, counts):
        bar = "#" * int(40 * c / total)
        lines.append(f"  {lab:>14}: {c:5d}  {bar}")
    return "\n".join(lines)


def top_n(metrics, field, n=15):
    rows = [(w, r.get(field, 0) or 0) for w, r in metrics.items()]
    rows.sort(key=lambda kv: kv[1], reverse=True)
    return rows[:n]


def concentration(metrics, field):
    vals = sorted((r.get(field, 0) or 0 for r in metrics.values()), reverse=True)
    total = sum(vals) or 1
    def share(k):
        return 100.0 * sum(vals[:k]) / total
    return {"top1": share(1), "top5": share(5), "top10": share(10),
            "top25": share(25), "top50": share(50)}


def main():
    metrics = common.read_json(config.WALLET_METRICS_JSON)
    if metrics is None:
        sys.exit("ERROR: no wallet-metrics.json -- run build_wallet_metrics.py first.")
    cursor = common.read_json(config.CURSOR_JSON) or {}
    has_ownership = any(r.get("hasOwnership") for r in metrics.values())

    holders = {w: r for w, r in metrics.items() if (r.get("currentHoldings", 0) or 0) > 0}
    voters = {w: r for w, r in metrics.items() if r.get("hasVotes")}
    ever_held = {w: r for w, r in metrics.items()
                 if (r.get("distinctTokensEverHeld", 0) or 0) > 0}
    minters = {w: r for w, r in metrics.items() if (r.get("mintedCount", 0) or 0) > 0}

    date = (datetime.datetime.fromtimestamp(
                cursor["snapshot_timestamp"], datetime.timezone.utc).date()
            if cursor.get("snapshot_timestamp") else datetime.date.today())
    L = []
    L.append(f"# Participation data exploration ({date})\n")
    L.append("## Summary\n")
    L.append(f"- Snapshot block: **{cursor.get('snapshot_block', 'n/a')}** "
             f"(ts {cursor.get('snapshot_timestamp', 'n/a')}, {date})")
    L.append(f"- Wallets seen (ever held or voted): **{len(metrics)}**")
    if has_ownership:
        L.append(f"- Wallets ever held an xPunk: **{len(ever_held)}**; "
                 f"holders at snapshot: **{len(holders)}**; minters: **{len(minters)}**")
    L.append(f"- Snapshot voters (or authors): **{len(voters)}**")
    if has_ownership:
        both = sum(1 for w in metrics if metrics[w].get("hasVotes")
                   and (metrics[w].get("distinctTokensEverHeld", 0) or 0) > 0)
        L.append(f"- Held AND voted: **{both}**; "
                 f"held but never voted: **{len(ever_held) - both}**; "
                 f"voted but never held (per this contract): "
                 f"**{len(voters) - both}**")
    L.append("")

    if not has_ownership:
        L.append("> NOTE: ownership timeline not present yet -- this report "
                 "covers governance only. Re-run after fetch_transfers.\n")

    # --- ownership distributions ---
    if has_ownership:
        L.append("## Ownership distributions (percentiles)\n")
        L.append("| metric | p50 | p75 | p90 | p95 | p99 | max |")
        L.append("|---|--:|--:|--:|--:|--:|--:|")
        for field, label in [
            ("currentHoldings", "current holdings"),
            ("distinctTokensEverHeld", "distinct ever held"),
            ("peakHoldings", "peak holdings"),
            ("mintedCount", "minted count"),
            ("tokenDaysHeld_adj", "token-days held (adj)"),
            ("longestSingleHoldDays", "longest single hold (days)"),
            ("tenureDays", "tenure (days)"),
            ("dispositions", "dispositions (sells)"),
            ("flipRatio", "flip ratio"),
        ]:
            vals = [metrics[w].get(field, 0) or 0 for w in ever_held]
            L.append(fmt_row(label, pctiles(vals)))
        L.append("")

        # loyalty flags
        diamond = sum(1 for r in metrics.values() if r.get("isDiamondHand"))
        since_mint = sum(1 for r in metrics.values() if r.get("stillHoldingSinceMint"))
        sold_all = sum(1 for r in metrics.values() if r.get("everSoldAll"))
        L.append("## Loyalty signals\n")
        L.append(f"- Diamond hands (hold >0, never sold any): **{diamond}**")
        L.append(f"- Hold >=1 token continuously since mint: **{since_mint}**")
        L.append(f"- Sold everything (held then ->0): **{sold_all}**\n")

        # whale concentration
        L.append("## Whale concentration (share of total)\n")
        L.append("| metric | top1 | top5 | top10 | top25 | top50 |")
        L.append("|---|--:|--:|--:|--:|--:|")
        for field, label in [("currentHoldings", "current holdings"),
                             ("tokenDaysHeld_adj", "token-days held"),
                             ("distinctTokensEverHeld", "distinct ever held")]:
            c = concentration(ever_held, field)
            L.append(f"| {label} | {c['top1']:.1f}% | {c['top5']:.1f}% | "
                     f"{c['top10']:.1f}% | {c['top25']:.1f}% | {c['top50']:.1f}% |")
        L.append("")

        # holdings histogram
        L.append("## Holdings histogram (current)\n```")
        vals = [metrics[w].get("currentHoldings", 0) or 0 for w in holders]
        L.append(histogram(vals, [1, 2, 3, 5, 10, 25, 50],
                           ["1", "2", "3", "4-5", "6-10", "11-25", "26-50", "50+"]))
        L.append("```\n")

        # top minters / holders
        L.append("## Top minters (by minted count)\n```")
        for w, n in top_n(minters, "mintedCount", 12):
            L.append(f"  {w}  minted={int(n)}  "
                     f"held_now={metrics[w].get('currentHoldings', 0)}  "
                     f"tokenDays={metrics[w].get('tokenDaysHeld_adj', 0):,.0f}")
        L.append("```\n")
        L.append("## Top holders at snapshot\n```")
        for w, n in top_n(holders, "currentHoldings", 12):
            L.append(f"  {w}  held={int(n)}  "
                     f"sinceMint={metrics[w].get('mintToSnapshotTokens', 0)}  "
                     f"voted={metrics[w].get('proposalsVoted', 0)}")
        L.append("```\n")

    # --- governance ---
    L.append("## Governance distributions (percentiles)\n")
    L.append("| metric | p50 | p75 | p90 | p95 | p99 | max |")
    L.append("|---|--:|--:|--:|--:|--:|--:|")
    for field, label in [("proposalsVoted", "proposals voted"),
                         ("voteRate", "vote rate"),
                         ("proposalsAuthored", "proposals authored"),
                         ("avgVotingPower", "avg voting power")]:
        vals = [metrics[w].get(field, 0) or 0 for w in voters] or [0]
        pc = pctiles(vals)
        L.append("| " + label + " | "
                 + " | ".join(f"{pc[p]:.2f}" for p in (50, 75, 90, 95, 99, 100)) + " |")
    L.append("")

    os.makedirs(FINDINGS_DIR, exist_ok=True)
    out_path = os.path.join(FINDINGS_DIR,
                            f"participation-data-exploration-{date}.md")
    with open(out_path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(L) + "\n")
    print(f"  wrote {out_path}")
    print(f"  wallets={len(metrics)} holders={len(holders)} "
          f"voters={len(voters)} minters={len(minters)}")


if __name__ == "__main__":
    main()
