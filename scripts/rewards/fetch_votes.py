"""Phase 1b: fetch Snapshot.org governance history for the DAO space.

Pulls every proposal and every vote for `expansiondao.eth` from the Snapshot
GraphQL hub. Proposals paginate by skip (there are only dozens). Votes paginate
by a `created_gt` cursor because Snapshot caps skip at 5000.

Outputs:
  .context/data/rewards/snapshot/proposals.json   (full list)
  .context/data/rewards/snapshot/votes.jsonl       (append-only, resumable)

Usage:
  python scripts/rewards/fetch_votes.py
  python scripts/rewards/fetch_votes.py --reset
"""

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import config  # noqa: E402
import common  # noqa: E402

PAGE = 1000

PROPOSALS_QUERY = """
query($space: String!, $skip: Int!) {
  proposals(first: 1000, skip: $skip,
    where: { space: $space },
    orderBy: "created", orderDirection: asc) {
    id title state created start end snapshot author choices type
    scores scores_total votes
  }
}
"""

VOTES_QUERY = """
query($space: String!, $created_gt: Int!) {
  votes(first: 1000,
    where: { space: $space, created_gt: $created_gt },
    orderBy: "created", orderDirection: asc) {
    id voter created choice vp vp_state
    proposal { id }
  }
}
"""


def graphql(query, variables):
    data = common._post_with_retry(
        config.SNAPSHOT_GRAPHQL, {"query": query, "variables": variables})
    if "errors" in data and data["errors"]:
        raise common.RpcError(f"snapshot graphql: {data['errors']}")
    return data["data"]


def fetch_proposals():
    out = []
    skip = 0
    while True:
        page = graphql(PROPOSALS_QUERY, {"space": config.SNAPSHOT_SPACE, "skip": skip})
        rows = page["proposals"]
        if not rows:
            break
        out.extend(rows)
        print(f"  proposals: +{len(rows)} (total {len(out)})")
        if len(rows) < PAGE:
            break
        skip += PAGE
    common.write_json(config.PROPOSALS_JSON, out)

    ids = {p["id"] for p in out}
    missing = config.KNOWN_PROPOSAL_IDS - ids
    if missing:
        print(f"  WARN: expected proposal IDs not found: {missing}", file=sys.stderr)
    else:
        print("  sanity: XIP 24 + XIP 25 proposals present")
    return out


def fetch_votes(reset):
    if reset and os.path.exists(config.VOTES_JSONL):
        os.remove(config.VOTES_JSONL)

    # Resume from the latest `created` already stored.
    created_gt = 0
    seen = set()
    for rec in common.read_jsonl(config.VOTES_JSONL):
        seen.add(rec["id"])
        created_gt = max(created_gt, rec["created"])

    total = len(seen)
    if total:
        print(f"  votes: resuming from created_gt={created_gt} ({total} stored)")
    while True:
        page = graphql(VOTES_QUERY,
                        {"space": config.SNAPSHOT_SPACE, "created_gt": created_gt})
        rows = page["votes"]
        if not rows:
            break
        fresh = []
        for v in rows:
            if v["id"] in seen:
                continue
            seen.add(v["id"])
            fresh.append({
                "id": v["id"],
                "voter": common.norm_addr(v["voter"]),
                "created": v["created"],
                "choice": v["choice"],
                "vp": v["vp"],
                "vp_state": v["vp_state"],
                "proposalId": v["proposal"]["id"] if v["proposal"] else None,
            })
        if fresh:
            common.append_jsonl(config.VOTES_JSONL, fresh)
            total += len(fresh)
        new_cursor = max(v["created"] for v in rows)
        print(f"  votes: +{len(fresh)} (total {total}, created_gt={new_cursor})")
        if new_cursor == created_gt:
            # All rows share one timestamp; nudge past to avoid an infinite loop.
            created_gt += 1
        else:
            created_gt = new_cursor
        if len(rows) < PAGE:
            break
    print(f"  votes complete: {total} total")


def main():
    ap = argparse.ArgumentParser(description="Fetch Snapshot governance history")
    ap.add_argument("--reset", action="store_true")
    args = ap.parse_args()

    config.ensure_dirs()
    print(f"  space: {config.SNAPSHOT_SPACE}")
    fetch_proposals()
    fetch_votes(args.reset)
    print("  done.")


if __name__ == "__main__":
    main()
