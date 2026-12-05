"""Phase 1a: fetch the full Transfer history of the original ExpansionPunks.

Scans `eth_getLogs` for the ERC721 Transfer topic on the original contract from
its deploy block to a pinned snapshot block, with adaptive block chunking (halves
the range on provider result-limit errors) and a resumable cursor. Then fetches
real block timestamps for every block that carried a transfer (needed for
holding-duration math -- never approximated).

Usage:
  python scripts/rewards/fetch_transfers.py            # pin to latest, resume
  python scripts/rewards/fetch_transfers.py --block N  # pin to an explicit block
  python scripts/rewards/fetch_transfers.py --reset    # discard prior progress
  python scripts/rewards/fetch_transfers.py --extend-to N|finalized
                                         # move a completed scan forward to a later block

Resumable: re-run after an interruption and it continues from cursor.json.
"""

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import config  # noqa: E402
import common  # noqa: E402

INITIAL_STEP = 40000     # starting block-chunk size (Infura handles wide ranges)
MIN_STEP = 1             # floor when halving on result-limit errors
TS_FLUSH_EVERY = 250     # persist the timestamp cache every N new blocks


def _result_limit_error(err):
    """True if the provider rejected the range for returning too many logs."""
    msg = str(err).lower()
    return any(s in msg for s in (
        "more than", "10000 results", "query returned more than",
        "response size", "log response size exceeded", "limit exceeded",
        "too many", "block range", "this block range should work",
        "query exceeds", "max results", "range",
    ))


def find_deploy_block(rpc, contract, snapshot_block):
    """Binary-search the earliest block where the contract has code.

    Requires an archive-capable node (historical eth_getCode). If the provider
    ignores the block tag (returns code at block 1), we can't trust the search,
    so fall back to the configured hint or 0.
    """
    if config.DEPLOY_BLOCK_HINT is not None:
        return config.DEPLOY_BLOCK_HINT

    def has_code(block):
        return rpc.get_code(contract, block) not in ("0x", "0x0", "", None)

    # Archive sanity check: this contract did NOT exist at block 1.
    try:
        if has_code(1):
            print("  WARN: provider returns code at block 1 (non-archive?); "
                  "starting scan from block 0", file=sys.stderr)
            return 0
    except common.RpcError:
        print("  WARN: historical eth_getCode failed; starting from block 0",
              file=sys.stderr)
        return 0

    lo, hi = 1, snapshot_block
    while lo < hi:
        mid = (lo + hi) // 2
        if has_code(mid):
            hi = mid
        else:
            lo = mid + 1
    return lo


def decode_transfer(log):
    topics = log["topics"]
    return {
        "blockNumber": int(log["blockNumber"], 16),
        "logIndex": int(log["logIndex"], 16),
        "txHash": log["transactionHash"],
        "from": common.topic_to_address(topics[1]),
        "to": common.topic_to_address(topics[2]),
        "tokenId": common.topic_to_int(topics[3]),
    }


def scan_range(rpc, contract, start, end):
    """Yield decoded transfers for [start, end], halving on result-limit errors."""
    logs = None
    try:
        logs = rpc.get_logs(
            address=contract,
            topics=[config.TRANSFER_TOPIC],
            from_block=start, to_block=end,
        )
    except common.RpcError as e:
        if start == end or not _result_limit_error(e):
            raise
    if logs is not None:
        for log in logs:
            yield decode_transfer(log)
        return
    # Too many results: split the range and recurse.
    mid = (start + end) // 2
    yield from scan_range(rpc, contract, start, mid)
    yield from scan_range(rpc, contract, mid + 1, end)


def fetch_logs(rpc, cursor):
    contract = config.ORIGINAL_CONTRACT
    snapshot_block = cursor["snapshot_block"]
    resume_from = cursor.get("last_completed_block")
    start = (resume_from + 1) if resume_from is not None else cursor["deploy_block"]

    step = INITIAL_STEP
    total = cursor.get("transfers_written", 0)
    while start <= snapshot_block:
        end = min(start + step - 1, snapshot_block)
        batch = list(scan_range(rpc, contract, start, end))
        if batch:
            batch.sort(key=lambda r: (r["blockNumber"], r["logIndex"]))
            common.append_jsonl(config.TRANSFERS_JSONL, batch)
            total += len(batch)
        cursor["last_completed_block"] = end
        cursor["transfers_written"] = total
        common.write_json(config.CURSOR_JSON, cursor)
        pct = 100.0 * (end - cursor["deploy_block"] + 1) / max(
            1, snapshot_block - cursor["deploy_block"] + 1)
        print(f"  blocks {start}-{end}  (+{len(batch)} transfers, "
              f"{total} total, {pct:4.1f}%)")
        start = end + 1
    return total


TS_BATCH = 100  # blocks per batched JSON-RPC request


def fetch_timestamps(rpc):
    """Fill block-timestamps.json for every block that carried a transfer.

    Uses batched eth_getBlockByNumber (100/request) on the timestamp endpoint
    (Alchemy — clean large batches) — single calls would be far too slow across
    tens of thousands of distinct transfer blocks.
    """
    rpc = common.JsonRpc(config.timestamp_rpc_url())
    cache = common.read_json(config.BLOCK_TS_JSON, default={}) or {}
    needed = sorted({rec["blockNumber"] for rec in common.read_jsonl(config.TRANSFERS_JSONL)
                     if str(rec["blockNumber"]) not in cache})
    if not needed:
        print(f"  timestamps: all {len(cache)} blocks already cached")
        return cache
    print(f"  timestamps: fetching {len(needed)} new blocks "
          f"({len(cache)} cached, batched {TS_BATCH}/req)")
    done = 0
    for i in range(0, len(needed), TS_BATCH):
        chunk = needed[i:i + TS_BATCH]
        calls = [("eth_getBlockByNumber", [hex(b), False]) for b in chunk]
        blocks = rpc.batch_call(calls)
        for b, blk in zip(chunk, blocks):
            cache[str(b)] = int(blk["timestamp"], 16)
        done += len(chunk)
        common.write_json(config.BLOCK_TS_JSON, cache)
        if done % (TS_BATCH * 20) == 0 or done == len(needed):
            print(f"    ...{done}/{len(needed)}")
    return cache


def extend_cursor(rpc, cursor, target):
    snap = rpc.call("eth_getBlockByNumber", [
        target if target == "finalized" else hex(int(target)), False])
    block = int(snap["number"], 16)
    if block == cursor["snapshot_block"]:
        print(f"  extend: already pinned to {block}")
        return
    if block < cursor["snapshot_block"]:
        sys.exit(f"ERROR: --extend-to {block} is before the pinned block {cursor['snapshot_block']}.")
    if cursor["last_completed_block"] != cursor["snapshot_block"]:
        sys.exit("ERROR: finish the pinned scan before extending it.")
    print(f"  extend: {cursor['snapshot_block']} -> {block} (ts {int(snap['timestamp'], 16)})")
    cursor.update({
        "snapshot_block": block,
        "snapshot_block_hash": snap["hash"],
        "snapshot_timestamp": int(snap["timestamp"], 16),
    })
    common.write_json(config.CURSOR_JSON, cursor)


def main():
    ap = argparse.ArgumentParser(description="Fetch ExpansionPunks Transfer history")
    ap.add_argument("--block", type=int, default=None,
                    help="Pin snapshot block (default: latest at first run)")
    ap.add_argument("--reset", action="store_true",
                    help="Discard prior progress and start over")
    ap.add_argument("--extend-to", default=None,
                    help="Repin a completed scan to a later block (number or 'finalized') "
                         "and fetch only the new range")
    args = ap.parse_args()

    config.ensure_dirs()
    rpc = common.JsonRpc(config.mainnet_rpc_url())

    if args.reset:
        for p in (config.TRANSFERS_JSONL, config.CURSOR_JSON, config.BLOCK_TS_JSON):
            if os.path.exists(p):
                os.remove(p)
        print("  reset: cleared transfers, cursor, timestamps")

    cursor = common.read_json(config.CURSOR_JSON, default=None)
    if cursor is None:
        snapshot_block = args.block if args.block is not None else rpc.block_number()
        snap = rpc.get_block(snapshot_block, False)
        print(f"  pinning snapshot block {snapshot_block} "
              f"(ts {int(snap['timestamp'], 16)})")
        deploy_block = find_deploy_block(rpc, config.ORIGINAL_CONTRACT, snapshot_block)
        print(f"  deploy block: {deploy_block}")
        cursor = {
            "snapshot_block": snapshot_block,
            "snapshot_block_hash": snap["hash"],
            "snapshot_timestamp": int(snap["timestamp"], 16),
            "deploy_block": deploy_block,
            "last_completed_block": None,
            "transfers_written": 0,
        }
        common.write_json(config.CURSOR_JSON, cursor)
    elif args.extend_to is not None:
        extend_cursor(rpc, cursor, args.extend_to)
    else:
        if args.block is not None and args.block != cursor["snapshot_block"]:
            sys.exit(f"ERROR: cursor pinned to block {cursor['snapshot_block']} "
                     f"but --block {args.block} given. Use --reset to repin.")
        print(f"  resuming: snapshot block {cursor['snapshot_block']}, "
              f"last completed {cursor['last_completed_block']}")

    total = fetch_logs(rpc, cursor)
    print(f"  transfers complete: {total} events")
    fetch_timestamps(rpc)
    print("  done.")


if __name__ == "__main__":
    main()
