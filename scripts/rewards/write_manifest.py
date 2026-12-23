"""Phase 4b: write the reproducibility manifest.

Single source of truth for the post-snapshot public reveal: the pinned snapshot
block (+ hash + timestamp), the inputs, and a sha256 of every file that fed the
result — including the SECRET rubric/exclusions, so their later publication is
tamper-evident against the hash recorded here. Re-running the pipeline against the
same block + same config hashes reproduces scores.json and merkle.json byte for
byte.

Output: .context/data/rewards/manifest.json
"""

import datetime
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(__file__))
import config  # noqa: E402
import common  # noqa: E402


def _hash(path):
    return common.sha256_file(path) if os.path.exists(path) else None


def _git_commit():
    try:
        out = subprocess.run(["git", "rev-parse", "HEAD"], cwd=config.REPO_ROOT,
                             capture_output=True, text=True, check=True)
        return out.stdout.strip()
    except (subprocess.SubprocessError, OSError):
        return None


def main():
    if config.PROVISIONAL:
        sys.exit("ERROR: provisional runs write run.json via provisional.py, not the release manifest.")
    config.ensure_dirs()
    cursor = common.read_json(config.CURSOR_JSON)
    if cursor is None:
        sys.exit("ERROR: no cursor.json -- run fetch_transfers.py first.")
    merkle = common.read_json(config.MERKLE_JSON, default={})

    manifest = {
        "generatedAt": datetime.datetime.now(datetime.timezone.utc)
        .isoformat(timespec="seconds"),
        "gitCommit": _git_commit(),
        "snapshotBlock": cursor["snapshot_block"],
        "snapshotBlockHash": cursor["snapshot_block_hash"],
        "snapshotTimestamp": cursor["snapshot_timestamp"],
        "deployBlock": cursor["deploy_block"],
        "contract": config.ORIGINAL_CONTRACT,
        "snapshotSpace": config.SNAPSHOT_SPACE,
        "rpcProvider": config.mainnet_rpc_provider(),
        "poolWei": str(config.POOL_WEI),
        "rubricVersion": common.read_json(config.FINAL_RUBRIC_JSON, default={}).get("version"),
        "merkleRoot": merkle.get("root"),
        "merkleLeafCount": merkle.get("leafCount"),
        "transfersWritten": cursor.get("transfers_written"),
        "hashes": {
            "rubric": _hash(config.FINAL_RUBRIC_JSON),
            "knownAddresses": _hash(config.KNOWN_ADDRESSES_JSON),
            "exclusions": _hash(config.FINAL_EXCLUSIONS_JSON),
            "transfers": _hash(config.TRANSFERS_JSONL),
            "votes": _hash(config.VOTES_JSONL),
            "proposals": _hash(config.PROPOSALS_JSON),
            "walletMetrics": _hash(config.WALLET_METRICS_JSON),
            "scores": _hash(config.SCORES_JSON),
            "allocations": _hash(config.ALLOCATIONS_JSON),
            "merkle": _hash(config.MERKLE_JSON),
        },
    }
    common.write_json(config.MANIFEST_JSON, manifest)
    print(f"  snapshot block {manifest['snapshotBlock']} "
          f"(ts {manifest['snapshotTimestamp']})")
    print(f"  merkle root: {manifest['merkleRoot']}")
    print(f"  git commit: {manifest['gitCommit']}")
    print(f"  wrote {config.MANIFEST_JSON}")


if __name__ == "__main__":
    main()
