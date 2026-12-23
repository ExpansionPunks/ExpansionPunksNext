"""Phase 2a: replay Transfer events into per-token ownership timelines.

Reads raw transfers + block timestamps, replays each token's transfers in
(blockNumber, logIndex) order to produce ordered ownership intervals. Marketplace
/ escrow / vault holders (from known-addresses.json, behavior 'passthrough') are
flagged `viaMarketplace` so duration metrics can be computed both raw and
marketplace-adjusted downstream. The open interval is closed at the pinned
snapshot timestamp.

Output: .context/data/rewards/derived/token-timeline.json
"""

import os
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(__file__))
import config  # noqa: E402
import common  # noqa: E402


def load_passthrough():
    ka = common.read_json(config.KNOWN_ADDRESSES_JSON, default={"addresses": {}})
    return {
        common.norm_addr(a)
        for a, meta in ka["addresses"].items()
        if meta.get("behavior") == "passthrough"
    }


def load_transfers_deduped():
    """Read transfers.jsonl, dropping any duplicates from interrupted resumes."""
    seen = set()
    rows = []
    for rec in common.read_jsonl(config.TRANSFERS_JSONL):
        key = (rec["blockNumber"], rec["logIndex"])
        if key in seen:
            continue
        seen.add(key)
        rows.append(rec)
    return rows


def build():
    cursor = common.read_json(config.CURSOR_JSON)
    if cursor is None:
        sys.exit("ERROR: no cursor.json -- run fetch_transfers.py first.")
    snapshot_ts = cursor["snapshot_timestamp"]
    snapshot_block = cursor["snapshot_block"]

    block_ts = common.read_json(config.BLOCK_TS_JSON, default={}) or {}

    def ts_of(block):
        t = block_ts.get(str(block))
        if t is None:
            raise SystemExit(f"missing timestamp for block {block} -- "
                             "re-run fetch_transfers.py to backfill")
        return t

    passthrough = load_passthrough()
    transfers = load_transfers_deduped()

    by_token = defaultdict(list)
    for r in transfers:
        by_token[r["tokenId"]].append(r)

    timeline = {}
    for token_id, rows in by_token.items():
        rows.sort(key=lambda r: (r["blockNumber"], r["logIndex"]))
        first = rows[0]
        minter = first["to"]
        mint_block = first["blockNumber"]
        mint_ts = ts_of(mint_block)

        intervals = []
        # Each transfer opens an interval for `to`, closed by the next transfer.
        for i, r in enumerate(rows):
            owner = r["to"]
            if common.is_zero(owner):
                continue  # burn -- no owner interval
            from_block = r["blockNumber"]
            from_ts = ts_of(from_block)
            if i + 1 < len(rows):
                nxt = rows[i + 1]
                to_block = nxt["blockNumber"]
                to_ts = ts_of(to_block)
                current = False
            else:
                to_block = snapshot_block
                to_ts = snapshot_ts
                current = True
            intervals.append({
                "owner": owner,
                "fromBlock": from_block,
                "fromTs": from_ts,
                "toBlock": to_block,
                "toTs": to_ts,
                "heldSeconds": max(0, to_ts - from_ts),
                "viaMarketplace": owner in passthrough,
                "isMintInterval": common.is_zero(r["from"]),
                "current": current,
            })

        owner_at_snapshot = intervals[-1]["owner"] if intervals else None
        timeline[str(token_id)] = {
            "mintBlock": mint_block,
            "mintTs": mint_ts,
            "minter": minter,
            "transferCount": len(rows),
            "ownerAtSnapshot": owner_at_snapshot,
            "intervals": intervals,
        }

    common.write_json(config.TOKEN_TIMELINE_JSON, timeline)

    # --- sanity / coverage report ---
    n_tokens = len(timeline)
    expected = config.TOKEN_COUNT
    print(f"  tokens with history: {n_tokens} / {expected}")
    missing = [tid for tid in range(config.TOKEN_ID_MIN, config.TOKEN_ID_MAX + 1)
               if str(tid) not in timeline]
    if missing:
        print(f"  WARN: {len(missing)} tokens have no transfers "
              f"(first few: {missing[:5]})", file=sys.stderr)
    # Every mint should come from the zero address.
    bad_mint = [tid for tid, t in timeline.items()
                if t["intervals"] and not common.is_zero(
                    load_first_from(by_token[int(tid)]))]
    if bad_mint:
        print(f"  WARN: {len(bad_mint)} tokens' first transfer is not a mint "
              f"(from != 0x0): {bad_mint[:5]}", file=sys.stderr)
    else:
        print("  sanity: every token's first transfer is a mint from 0x0")
    print(f"  wrote {config.TOKEN_TIMELINE_JSON}")


def load_first_from(rows):
    rows = sorted(rows, key=lambda r: (r["blockNumber"], r["logIndex"]))
    return rows[0]["from"]


if __name__ == "__main__":
    config.ensure_dirs()
    build()
