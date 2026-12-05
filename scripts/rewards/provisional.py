"""Provisional participation-reward previews for the holder reward checker.

Subcommands (driven by run-provisional.ps1, each reads the same env overrides
as the pipeline stages, see config.py):

  pools    treasury inputs -> pools.json with the exact-wei XIP 25 split
  seed     copy the published caches into a variant root so they can be extended
  preview  allocations + merkle -> web preview (index.json + address shards)
  compare  recipient / payout movement between allocation sets

Nothing here writes into the production output/ tree or manifest.json.
"""

import argparse
import datetime
import json
import os
import shutil
import statistics
import sys

sys.path.insert(0, os.path.dirname(__file__))
import common  # noqa: E402
import config  # noqa: E402
import score  # noqa: E402

WEI = 10 ** 18
MAX_SUPPLY = 10_000  # RewardsDistributor.MAX_SUPPLY, the basePerPunk divisor
PREVIEW_SCHEMA = "xpunks-participation-preview/1"
SHARD_THRESHOLD_BYTES = 300_000


def eth_to_wei(text):
    whole, _, frac = text.partition(".")
    if len(frac) > 18:
        raise SystemExit(f"ERROR: more than 18 decimals in {text}")
    return int(whole) * WEI + int((frac or "0").ljust(18, "0"))


def fmt_eth(wei):
    return f"{wei // WEI}.{wei % WEI:018d}"


def utc_iso(ts):
    return datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


# --- pools -----------------------------------------------------------------
def cmd_pools(args):
    parts = {}
    for item in args.asset:
        name, _, amount = item.partition("=")
        parts[name] = eth_to_wei(amount)
    core = eth_to_wei(args.core_liquid_eth)
    if sum(parts.values()) != core:
        raise SystemExit(f"ERROR: assets sum to {fmt_eth(sum(parts.values()))}, "
                         f"not the stated core liquid {args.core_liquid_eth}")
    xip24 = eth_to_wei(args.xip24_eth)
    tally = core - xip24
    base = tally * 40 // 100
    participation = tally * 30 // 100
    grants = tally * 25 // 100
    supporting = tally - base - participation - grants
    funding_target = base + participation
    base_per_punk = (funding_target - participation) // MAX_SUPPLY
    if funding_target - participation < MAX_SUPPLY:
        raise SystemExit("ERROR: constructor would revert InvalidFundingTarget")

    out = {
        "provisional": True,
        "generatedAt": now_iso(),
        "treasury": {
            "source": args.source,
            "block": args.treasury_block,
            "blockTimestamp": args.treasury_time,
            "assetsWei": {k: str(v) for k, v in parts.items()},
            "coreLiquidWei": str(core),
            "note": "USDC is a QuoterV2 full-balance quote, not a realised swap. "
                    "BLURPOOL and the legacy-contract ETH are not included.",
        },
        "xip24Wei": str(xip24),
        "tallyWei": str(tally),
        "baseWei": str(base),
        "participationTotalWei": str(participation),
        "grantsWei": str(grants),
        "supportingWei": str(supporting),
        "fundingTargetWei": str(funding_target),
        "basePerPunkWei": str(base_per_punk),
        "baseDustWei": str(base - base_per_punk * MAX_SUPPLY),
        "maxSupply": MAX_SUPPLY,
        "arithmetic": [
            f"T = coreLiquid - XIP24 = {fmt_eth(core)} - {fmt_eth(xip24)} = {fmt_eth(tally)} ETH",
            f"base = floor(40% T) = {base}",
            f"participationTotal = floor(30% T) = {participation}",
            f"grants = floor(25% T) = {grants}",
            f"supporting = T - base - participation - grants = {supporting}",
            f"fundingTarget = base + participationTotal = {funding_target}",
            f"basePerPunk = floor((fundingTarget - participationTotal) / {MAX_SUPPLY}) = {base_per_punk}",
        ],
    }
    common.write_json(args.out, out)
    for line in out["arithmetic"]:
        print("  " + line)
    print(f"  wrote {args.out}")


# --- seed ------------------------------------------------------------------
def cmd_seed(args):
    src = config.PRODUCTION_DATA_ROOT
    if os.path.abspath(config.DATA_ROOT) == os.path.abspath(src):
        raise SystemExit("ERROR: set REWARDS_DATA_ROOT to the variant root before seeding.")
    if os.path.exists(config.CURSOR_JSON):
        print(f"  seed: {config.DATA_ROOT} already seeded")
        return
    manifest = common.read_json(os.path.join(src, "manifest.json"))
    for sub, name in (("raw", "transfers.jsonl"), ("raw", "block-timestamps.json"),
                      ("raw", "cursor.json"), ("snapshot", "proposals.json"),
                      ("snapshot", "votes.jsonl")):
        os.makedirs(os.path.join(config.DATA_ROOT, sub), exist_ok=True)
        shutil.copyfile(os.path.join(src, sub, name), os.path.join(config.DATA_ROOT, sub, name))
    for key, path in (("transfers", config.TRANSFERS_JSONL), ("votes", config.VOTES_JSONL),
                      ("proposals", config.PROPOSALS_JSON)):
        if common.sha256_file(path) != manifest["hashes"][key]:
            raise SystemExit(f"ERROR: seeded {key} does not match the published manifest hash")
    print(f"  seed: copied published caches (block {manifest['snapshotBlock']}) "
          f"into {config.DATA_ROOT}; hashes match manifest.json")


# --- preview ---------------------------------------------------------------
def rule_list(rubric):
    return ([("loyalty", r) for r in rubric["loyaltyRules"]]
            + [("governance", r) for r in rubric["governanceRules"]])


def cmd_preview(args):
    pools = common.read_json(args.pools)
    rubric = common.read_json(config.FINAL_RUBRIC_JSON)
    cursor = common.read_json(config.CURSOR_JSON)
    scores = common.read_json(config.SCORES_JSON)
    alloc = common.read_json(config.ALLOCATIONS_JSON)
    merkle = common.read_json(args.merkle)
    metrics = common.read_json(config.WALLET_METRICS_JSON)

    participation = int(pools["participationTotalWei"])
    amounts = {w: int(v) for w, v in alloc["allocations"].items()}
    leaf_sum = sum(int(leaf["amountWei"]) for leaf in merkle["leaves"])
    checks = {
        "allocationsPoolEqualsParticipationTotal": int(alloc["poolWei"]) == participation,
        "allocationsSumEqualsParticipationTotal": sum(amounts.values()) == participation,
        "merkleLeafSumEqualsParticipationTotal": leaf_sum == participation,
        "merklePoolEqualsParticipationTotal": int(merkle["poolWei"]) == participation,
        "merkleLeavesMatchAllocations": {l["address"]: int(l["amountWei"]) for l in merkle["leaves"]} == amounts,
        "merkleChainIdIsMainnet": merkle["chainId"] == 1,
        "noLeafBelowFloor": min(amounts.values()) >= int(rubric["allocation"]["minPayoutWei"]),
        "basePerPunkMatchesContract": int(pools["basePerPunkWei"]) == (
            int(pools["fundingTargetWei"]) - participation) // MAX_SUPPLY,
        "scoresSnapshotMatchesCursor": scores["snapshotBlock"] == cursor["snapshot_block"],
    }
    failed = [k for k, ok in checks.items() if not ok]
    if failed:
        raise SystemExit("ERROR: self-check failed: " + ", ".join(failed))

    rules = rule_list(rubric)
    wallets = {}
    for wallet, row in scores["scores"].items():
        c = row["components"]
        mask = 0
        for bit, (_, rule) in enumerate(rules):
            if score.eval_rule(metrics[wallet], rule) > 0:
                mask |= 1 << bit
        wallets[wallet] = [str(amounts.get(wallet, 0)), round(c["loyalty"], 1),
                           round(c["governance"], 1), round(c["overlap"], 1), mask]
    missing = set(amounts) - set(wallets)
    if missing:
        raise SystemExit(f"ERROR: {len(missing)} recipients have no score row")

    out_dir = args.out
    if os.path.isdir(out_dir):
        shutil.rmtree(out_dir)
    single = json.dumps(dict(sorted(wallets.items())), separators=(",", ":"))
    sharded = len(single.encode()) > SHARD_THRESHOLD_BYTES
    shard_sizes = {}
    if sharded:
        for prefix in "0123456789abcdef":
            part = {w: v for w, v in sorted(wallets.items()) if w[2] == prefix}
            path = os.path.join(out_dir, "shards", f"{prefix}.json")
            os.makedirs(os.path.dirname(path), exist_ok=True)
            body = json.dumps(part, separators=(",", ":")) + "\n"
            with open(path, "w", encoding="utf-8", newline="\n") as fh:
                fh.write(body)
            shard_sizes[prefix] = len(body.encode())
    else:
        os.makedirs(out_dir, exist_ok=True)
        with open(os.path.join(out_dir, "wallets.json"), "w", encoding="utf-8", newline="\n") as fh:
            fh.write(single + "\n")

    header = {
        "schema": PREVIEW_SCHEMA,
        "provisional": not args.final,
        "variant": args.variant,
        "generatedAt": now_iso(),
        "chainId": 1,
        "snapshot": {
            "block": cursor["snapshot_block"],
            "blockHash": cursor["snapshot_block_hash"],
            "timestamp": cursor["snapshot_timestamp"],
            "iso": utc_iso(cursor["snapshot_timestamp"]),
        },
        "rubric": {
            "name": rubric["name"],
            "version": rubric["version"],
            "sha256": common.sha256_file(config.FINAL_RUBRIC_JSON),
            "exclusionsSha256": common.sha256_file(config.FINAL_EXCLUSIONS_JSON),
            "publishedCutoffBlock": rubric["snapshotBlock"],
        },
        "treasury": pools["treasury"],
        "pools": {k: pools[k] for k in ("tallyWei", "baseWei", "participationTotalWei",
                                        "fundingTargetWei", "basePerPunkWei")},
        "minPayoutWei": rubric["allocation"]["minPayoutWei"],
        "recipientCount": len(amounts),
        "scoredWalletCount": len(wallets),
        ("merkleRoot" if args.final else "provisionalMerkleRoot"): merkle["root"],
        "inputs": {
            "transfers": common.sha256_file(config.TRANSFERS_JSONL),
            "votes": common.sha256_file(config.VOTES_JSONL),
            "proposals": common.sha256_file(config.PROPOSALS_JSON),
            "walletMetrics": common.sha256_file(config.WALLET_METRICS_JSON),
            "allocations": common.sha256_file(config.ALLOCATIONS_JSON),
            "merkle": common.sha256_file(args.merkle),
        },
        "selfChecks": checks,
        "lookup": ({"sharded": True, "keyChars": 1,
                    "path": "shards/{c}.json",
                    "c": "address.toLowerCase()[2] (first hex digit after 0x)",
                    "shardBytes": shard_sizes}
                   if sharded else {"sharded": False, "path": "wallets.json"}),
        "walletFields": ["participationWei", "loyaltyPoints", "governancePoints",
                         "overlapPoints", "ruleMask"],
        "rules": [{"bit": i, "id": r["id"], "component": comp}
                  for i, (comp, r) in enumerate(rules)],
        "notes": [
            ("FINAL. These are the amounts in the participation Merkle tree the reward contract is "
             "initialized with. Claims open once the treasury funds the contract." if args.final else
             "PROVISIONAL. Amounts move with the post-swap treasury snapshot and the ETH/USDC "
             "quote. No claim can be made against this data; the provisional Merkle root is not deployed."),
            "participationWei '0' means the wallet scored but fell below the minimum payout and "
            "was pruned. A wallet absent from its shard has no participation score.",
            "Base reward is not per wallet. It is basePerPunkWei times the number of punks the "
            "wallet itself migrates within 12 months of initialization (D1 in "
            "docs/xip-implementation-differences.md). Holding at the snapshot earns nothing by itself.",
            "Claiming participation requires the wallet to have migrated at least one punk first.",
        ],
    }
    common.write_json(os.path.join(out_dir, "index.json"), header)
    total = sum(shard_sizes.values()) if sharded else len(single.encode())
    print(f"  preview: {len(wallets)} wallets ({len(amounts)} paid), "
          f"{'16 shards' if sharded else 'single file'}, {total} bytes")
    print(f"  self-checks: {len(checks)}/{len(checks)} OK, leaf sum {leaf_sum} == {participation}")
    print(f"  wrote {out_dir}")


# --- compare ---------------------------------------------------------------
def dist_stats(amounts):
    values = sorted(amounts.values())
    total = sum(values)
    top10 = sum(values[-max(1, len(values) // 10):])
    return {
        "recipients": len(values),
        "sumWei": str(total),
        "minEth": values[0] / WEI,
        "p10Eth": values[len(values) // 10] / WEI,
        "medianEth": statistics.median(values) / WEI,
        "meanEth": total / len(values) / WEI,
        "p90Eth": values[len(values) * 9 // 10] / WEI,
        "maxEth": values[-1] / WEI,
        "top10PctShare": round(top10 / total, 4),
    }


def compare_pair(a, b, metrics_b, cutoff_ts):
    keys = set(a) | set(b)
    delta = {w: b.get(w, 0) - a.get(w, 0) for w in keys}
    entered = sorted(set(b) - set(a))
    left = sorted(set(a) - set(b))

    def row(w):
        return {"address": w, "fromEth": a.get(w, 0) / WEI, "toEth": b.get(w, 0) / WEI,
                "deltaEth": delta[w] / WEI}

    out = {
        "recipientsFrom": len(a), "recipientsTo": len(b),
        "inBoth": len(set(a) & set(b)), "entered": len(entered), "left": len(left),
        "sumAbsDeltaEth": sum(abs(d) for d in delta.values()) / WEI,
        "topGainers": [row(w) for w in sorted(keys, key=lambda w: (-delta[w], w))[:10]],
        "topLosers": [row(w) for w in sorted(keys, key=lambda w: (delta[w], w))[:10]],
    }
    if metrics_b is not None:
        bought_after = [w for w in entered
                        if (metrics_b.get(w, {}).get("firstAcquisitionTs") or 0) > cutoff_ts]
        out["enteredFirstAcquiredAfterOldCutoff"] = len(bought_after)
        out["enteredFirstAcquiredAfterOldCutoffEth"] = sum(b[w] for w in bought_after) / WEI
        out["enteredExistingWallets"] = len(entered) - len(bought_after)
        out["enteredExistingWalletsEth"] = sum(b[w] for w in entered if w not in bought_after) / WEI
        out["leftEthFrom"] = sum(a[w] for w in left) / WEI
    return out


def load_amounts(path):
    return {w: int(v) for w, v in common.read_json(path)["allocations"].items()}


def cmd_compare(args):
    sets = {}
    for item in args.set:
        label, _, path = item.partition("=")
        sets[label] = load_amounts(path)
    labels = list(sets)
    cutoff_ts = common.read_json(os.path.join(config.PRODUCTION_DATA_ROOT, "raw", "cursor.json"))[
        "snapshot_timestamp"]
    metrics = common.read_json(args.metrics) if args.metrics else None
    out = {
        "generatedAt": now_iso(),
        "oldCutoffTimestamp": cutoff_ts,
        "stats": {label: dist_stats(v) for label, v in sets.items()},
        "pairs": {},
    }
    for i in range(len(labels) - 1):
        a, b = labels[i], labels[i + 1]
        use_metrics = metrics if (args.metrics_for == b) else None
        out["pairs"][f"{a} -> {b}"] = compare_pair(sets[a], sets[b], use_metrics, cutoff_ts)
    common.write_json(args.out, out)
    for label, s in out["stats"].items():
        print(f"  {label}: {s['recipients']} recipients, median {s['medianEth']:.6f}, "
              f"max {s['maxEth']:.6f} ETH")
    for name, p in out["pairs"].items():
        print(f"  {name}: +{p['entered']} / -{p['left']}, sum|delta| {p['sumAbsDeltaEth']:.4f} ETH")
    print(f"  wrote {args.out}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("pools")
    p.add_argument("--asset", action="append", required=True, help="NAME=ETH amount, repeatable")
    p.add_argument("--core-liquid-eth", required=True)
    p.add_argument("--xip24-eth", required=True)
    p.add_argument("--source", required=True)
    p.add_argument("--treasury-block", type=int, required=True)
    p.add_argument("--treasury-time", required=True)
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_pools)

    p = sub.add_parser("seed")
    p.set_defaults(fn=cmd_seed)

    p = sub.add_parser("preview")
    p.add_argument("--pools", required=True)
    p.add_argument("--merkle", required=True)
    p.add_argument("--variant", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--final", action="store_true",
                   help="mark the preview as the final tree rather than a provisional run")
    p.set_defaults(fn=cmd_preview)

    p = sub.add_parser("compare")
    p.add_argument("--set", action="append", required=True, help="LABEL=allocations.json, in order")
    p.add_argument("--metrics", help="wallet-metrics.json for classifying entrants")
    p.add_argument("--metrics-for", help="label whose entrants --metrics classifies")
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_compare)

    args = ap.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
