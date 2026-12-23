"""Phase 2b: aggregate per-wallet ownership + governance metrics.

Joins the per-token ownership timeline with Snapshot voting history into one
per-wallet record. Ownership duration metrics are produced both raw and
marketplace-adjusted (escrow/vault intervals excluded). voteRate uses a
per-wallet eligibility denominator: only proposals created after the wallet
joined (first acquisition, or first vote as a fallback) count, so late joiners
aren't penalised for old votes.

If the ownership timeline is absent (transfers not yet fetched), governance
metrics are still written so the Snapshot half can be validated standalone.

Output: .context/data/rewards/derived/wallet-metrics.json
"""

import os
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(__file__))
import config  # noqa: E402
import common  # noqa: E402

DAY = 86400.0

# NFT bear-market window: a wallet that held >=1 token continuously from before
# BEAR_START through after BEAR_END demonstrably "held through the bear" -- the
# stretch when weak hands sold. Fixed/historical, so it can't be farmed now.
BEAR_START = 1654041600  # 2022-06-01 UTC
BEAR_END = 1685577600    # 2023-06-01 UTC


def proposal_contentiousness(proposals):
    """{proposalId: 1 - winning_share} -- 0 = unanimous, ->1 = evenly split."""
    out = {}
    for p in proposals:
        scores = p.get("scores") or []
        tot = sum(scores)
        out[p["id"]] = (1.0 - max(scores) / tot) if tot > 0 else 0.0
    return out


def compute_voting(proposals, votes):
    """Per-wallet raw governance aggregates (voteRate added later in the join)."""
    authored = defaultdict(int)
    for p in proposals:
        if p.get("author"):
            authored[common.norm_addr(p["author"])] += 1
    contentious = proposal_contentiousness(proposals)

    by_voter = defaultdict(list)
    for v in votes:
        by_voter[v["voter"]].append(v)

    out = {}
    for voter, vs in by_voter.items():
        proposals_voted = {v["proposalId"] for v in vs if v["proposalId"]}
        vps = [v["vp"] for v in vs if v["vp"] is not None]
        first, last = min(v["created"] for v in vs), max(v["created"] for v in vs)
        out[voter] = {
            "proposalsVoted": len(proposals_voted),
            "votedSinceTs": first,
            "lastVotedTs": last,
            "governanceSpanDays": round((last - first) / DAY, 2),
            "contentiousVoteCredit": round(
                sum(contentious.get(pid, 0.0) for pid in proposals_voted), 4),
            "avgVotingPower": (sum(vps) / len(vps)) if vps else 0.0,
            "maxVotingPower": max(vps) if vps else 0.0,
            "proposalsAuthored": authored.get(voter, 0),
        }
    # Authors who never voted still get credit for authoring.
    for author, n in authored.items():
        if author not in out:
            out[author] = {
                "proposalsVoted": 0, "votedSinceTs": None, "lastVotedTs": None,
                "governanceSpanDays": 0.0, "contentiousVoteCredit": 0.0,
                "avgVotingPower": 0.0, "maxVotingPower": 0.0,
                "proposalsAuthored": n,
            }
    return out


def compute_ownership(timeline, snapshot_ts):
    """Per-wallet ownership metrics from the per-token interval timeline."""
    agg = defaultdict(lambda: {
        "mintedCount": 0,
        "currentHoldings": 0,
        "distinctTokens": set(),
        "tokenSecondsHeld": 0.0,
        "tokenSecondsHeld_adj": 0.0,
        "longestSingleHoldSeconds": 0.0,
        "acquisitions": 0,
        "dispositions": 0,
        "mintToSnapshotTokens": 0,
        "firstAcquisitionTs": None,
        "lastAcquisitionTs": None,
        "lastDispositionTs": None,
        "lastTs": None,             # latest toTs seen (for history span)
        "heldThroughBear": False,
        "currentHoldingSeconds": 0.0,
        "_enterExit": [],  # (ts, +1/-1) for peak-holdings sweep
    })

    for tid, t in timeline.items():
        for iv in t["intervals"]:
            w = iv["owner"]
            a = agg[w]
            a["distinctTokens"].add(tid)
            held = iv["heldSeconds"]
            a["tokenSecondsHeld"] += held
            if not iv["viaMarketplace"]:
                a["tokenSecondsHeld_adj"] += held
                a["longestSingleHoldSeconds"] = max(
                    a["longestSingleHoldSeconds"], held)
                # held a real position continuously across the bear window
                if iv["fromTs"] <= BEAR_START and iv["toTs"] >= BEAR_END:
                    a["heldThroughBear"] = True
            if iv["isMintInterval"]:
                a["mintedCount"] += 1
            else:
                a["acquisitions"] += 1
            # tenure boundaries
            if a["firstAcquisitionTs"] is None:
                a["firstAcquisitionTs"] = iv["fromTs"]
            else:
                a["firstAcquisitionTs"] = min(a["firstAcquisitionTs"], iv["fromTs"])
            a["lastAcquisitionTs"] = (iv["fromTs"] if a["lastAcquisitionTs"] is None
                                      else max(a["lastAcquisitionTs"], iv["fromTs"]))
            if iv["current"]:
                a["currentHoldings"] += 1
                a["currentHoldingSeconds"] += held
            else:
                a["dispositions"] += 1
                a["lastDispositionTs"] = (iv["toTs"] if a["lastDispositionTs"] is None
                                          else max(a["lastDispositionTs"], iv["toTs"]))
            a["lastTs"] = iv["toTs"] if a["lastTs"] is None else max(a["lastTs"], iv["toTs"])
            a["_enterExit"].append((iv["fromTs"], 1))
            a["_enterExit"].append((iv["toTs"], -1))

        # still-holding-since-mint: the token's FIRST interval is current and
        # owned by the minter (never let go since mint).
        first = t["intervals"][0] if t["intervals"] else None
        if first and first["current"] and first["isMintInterval"]:
            agg[first["owner"]]["mintToSnapshotTokens"] += 1

    out = {}
    for w, a in agg.items():
        # peak simultaneous holdings via sweep line
        peak = cur = 0
        for ts, delta in sorted(a["_enterExit"], key=lambda x: (x[0], -x[1])):
            cur += delta
            peak = max(peak, cur)
        distinct = len(a["distinctTokens"])
        out[w] = {
            "mintedCount": a["mintedCount"],
            "currentHoldings": a["currentHoldings"],
            "distinctTokensEverHeld": distinct,
            "peakHoldings": peak,
            "tokenDaysHeld": round(a["tokenSecondsHeld"] / DAY, 4),
            "tokenDaysHeld_adj": round(a["tokenSecondsHeld_adj"] / DAY, 4),
            "longestSingleHoldDays": round(a["longestSingleHoldSeconds"] / DAY, 4),
            "currentHoldingDays": round(a["currentHoldingSeconds"] / DAY, 4),
            "tenureDays": round((snapshot_ts - a["firstAcquisitionTs"]) / DAY, 4)
            if a["firstAcquisitionTs"] else 0.0,
            "firstAcquisitionTs": a["firstAcquisitionTs"],
            "lastAcquisitionTs": a["lastAcquisitionTs"],
            "lastDispositionTs": a["lastDispositionTs"],
            "historySpanDays": round((a["lastTs"] - a["firstAcquisitionTs"]) / DAY, 2)
            if a["lastTs"] and a["firstAcquisitionTs"] else 0.0,
            "heldThroughBear": a["heldThroughBear"],
            "acquisitions": a["acquisitions"],
            "dispositions": a["dispositions"],
            "mintToSnapshotTokens": a["mintToSnapshotTokens"],
            "flipRatio": round(a["dispositions"] / max(distinct, 1), 4),
            "stillHoldingSinceMint": a["mintToSnapshotTokens"] > 0,
            "isDiamondHand": a["currentHoldings"] > 0 and a["dispositions"] == 0,
            "everSoldAll": a["dispositions"] > 0 and a["currentHoldings"] == 0,
        }
    return out


def merge(ownership, voting, proposals, snapshot_ts):
    """Combine into per-wallet records and compute eligibility-adjusted voteRate."""
    prop_created = sorted(p["created"] for p in proposals)

    def eligible_proposals(join_ts):
        if join_ts is None:
            return len(prop_created)
        return sum(1 for c in prop_created if c >= join_ts)

    wallets = set(ownership) | set(voting)
    merged = {}
    for w in sorted(wallets):  # stable key order -> reproducible file hash
        o = ownership.get(w, {})
        v = voting.get(w, {})
        # When did this wallet "join"? first acquisition, else first vote.
        join_ts = o.get("firstAcquisitionTs") or v.get("votedSinceTs")
        elig = eligible_proposals(join_ts)
        proposals_voted = v.get("proposalsVoted", 0)
        rec = {}
        rec.update(o)
        rec.update(v)
        rec["eligibleProposals"] = elig
        rec["voteRate"] = round(proposals_voted / elig, 4) if elig else 0.0
        rec["hasOwnership"] = bool(o)
        rec["hasVotes"] = proposals_voted > 0 or v.get("proposalsAuthored", 0) > 0
        merged[w] = rec
    return merged


def main():
    config.ensure_dirs()
    cursor = common.read_json(config.CURSOR_JSON)
    snapshot_ts = cursor["snapshot_timestamp"] if cursor else None

    raw_proposals = common.read_json(config.PROPOSALS_JSON, default=[]) or []
    raw_votes = list(common.read_jsonl(config.VOTES_JSONL))
    excluded_proposals = config.GOVERNANCE_EXCLUDED_PROPOSAL_IDS
    proposals = [p for p in raw_proposals if p.get("id") not in excluded_proposals]
    votes = [v for v in raw_votes if v.get("proposalId") not in excluded_proposals]
    voting = compute_voting(proposals, votes)
    print(f"  voting metrics: {len(voting)} wallets "
          f"({len(votes)} votes, {len(proposals)} proposals; "
          f"excluded {len(raw_votes) - len(votes)} votes from "
          f"{len(raw_proposals) - len(proposals)} proposals)")

    timeline = common.read_json(config.TOKEN_TIMELINE_JSON, default=None)
    if timeline and snapshot_ts:
        ownership = compute_ownership(timeline, snapshot_ts)
        print(f"  ownership metrics: {len(ownership)} wallets "
              f"({len(timeline)} tokens)")
    else:
        ownership = {}
        print("  ownership metrics: SKIPPED (no timeline yet -- voting only)",
              file=sys.stderr)

    merged = merge(ownership, voting, proposals,
                   snapshot_ts or (max((p["created"] for p in proposals), default=0)))
    common.write_json(config.WALLET_METRICS_JSON, merged)
    print(f"  wrote {config.WALLET_METRICS_JSON} ({len(merged)} wallets)")


if __name__ == "__main__":
    main()
