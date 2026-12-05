"""Central config + paths for the participation-reward pipeline.

All constants for the XIP 25 participation-reward distribution live here so every
stage (fetch -> derive -> score -> allocate -> merkle) reads one source of truth.

Reads secrets from the repo-root .env (no python-dotenv dependency; parsed by hand
to match the stdlib-only house style of the other scripts/).
"""

import os

# --- Repo layout -----------------------------------------------------------
# scripts/rewards/config.py -> repo root is two levels up.
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

PRODUCTION_DATA_ROOT = os.path.join(REPO_ROOT, ".context", "data", "rewards")

# Provisional runs (scripts/rewards/run-provisional.ps1) redirect caches and
# outputs so the production tree is never touched. Process env only: a stray
# .env line must not be able to repoint a production run.
DATA_ROOT = os.environ.get("REWARDS_DATA_ROOT") or PRODUCTION_DATA_ROOT
RAW_DIR = os.path.join(DATA_ROOT, "raw")
SNAPSHOT_DIR = os.path.join(DATA_ROOT, "snapshot")
DERIVED_DIR = os.path.join(DATA_ROOT, "derived")
OUTPUT_DIR = os.environ.get("REWARDS_OUTPUT_DIR") or os.path.join(DATA_ROOT, "output")
CONFIG_DIR = os.path.join(PRODUCTION_DATA_ROOT, "config")

# Raw extraction
TRANSFERS_JSONL = os.path.join(RAW_DIR, "transfers.jsonl")
BLOCK_TS_JSON = os.path.join(RAW_DIR, "block-timestamps.json")
CURSOR_JSON = os.path.join(RAW_DIR, "cursor.json")

# Snapshot governance
PROPOSALS_JSON = os.path.join(SNAPSHOT_DIR, "proposals.json")
VOTES_JSONL = os.path.join(SNAPSHOT_DIR, "votes.jsonl")

# Derived
TOKEN_TIMELINE_JSON = os.path.join(DERIVED_DIR, "token-timeline.json")
WALLET_METRICS_JSON = os.path.join(DERIVED_DIR, "wallet-metrics.json")
NORMALIZED_METRICS_JSON = os.path.join(DERIVED_DIR, "normalized-metrics.json")

# Output
SCORES_JSON = os.path.join(OUTPUT_DIR, "scores.json")
ALLOCATIONS_JSON = os.path.join(OUTPUT_DIR, "allocations.json")
MERKLE_JSON = os.path.join(OUTPUT_DIR, "merkle.json")
CLAIMS_CSV = os.path.join(OUTPUT_DIR, "claims.csv")

# Config (rubric + exclusions are SECRET until post-snapshot publication)
RUBRIC_JSON = os.path.join(CONFIG_DIR, "rubric.json")
KNOWN_ADDRESSES_JSON = os.path.join(CONFIG_DIR, "known-addresses.json")
EXCLUSIONS_JSON = os.path.join(CONFIG_DIR, "exclusions.json")
FINAL_RUBRIC_JSON = os.path.join(REPO_ROOT, "docs", "rewards", "participation-rubric-v1.json")
FINAL_EXCLUSIONS_JSON = os.path.join(REPO_ROOT, "docs", "rewards", "exclusions-v1.json")

MANIFEST_JSON = os.path.join(DATA_ROOT, "manifest.json")

ALL_DIRS = [RAW_DIR, SNAPSHOT_DIR, DERIVED_DIR, OUTPUT_DIR, CONFIG_DIR]

# --- Chain / collection ----------------------------------------------------
# Original ExpansionPunks ERC721Enumerable on Ethereum mainnet.
ORIGINAL_CONTRACT = "0x0d0167a823c6619d430b1a96ad85b888bcf97c37"
TOKEN_ID_MIN = 10000
TOKEN_ID_MAX = 19999
TOKEN_COUNT = TOKEN_ID_MAX - TOKEN_ID_MIN + 1  # 10000

ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"

# keccak256("Transfer(address,address,uint256)")
TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"

# Contract creation block (confirmed via archive eth_getCode binary search).
# Pinned as a constant so the scan needs no archive node and is reproducible.
# Set to None to re-discover via binary search instead.
DEPLOY_BLOCK_HINT = 13026517

# --- Snapshot governance ---------------------------------------------------
SNAPSHOT_SPACE = "expansiondao.eth"
SNAPSHOT_GRAPHQL = "https://hub.snapshot.org/graphql"
# Sanity-check IDs that MUST appear in the pulled proposal set.
KNOWN_PROPOSAL_IDS = {
    "0xa9c1feaca3f1b313e599a477bfba53211316e5f890de4c6c14ae782d8a82f782",  # XIP 24
    "0x9f9223a38b26a9a1aaf1069db234290a95e4c5885263c12512968b9b0cc58ecb",  # XIP 25
}

# Governance proposals omitted from participation-reward scoring. Keep these in
# the raw Snapshot archive, then filter them at derivation time so the source
# dataset remains complete and the scoring policy is explicit and reproducible.
GOVERNANCE_EXCLUDED_PROPOSAL_IDS = {
    "0x9f9223a38b26a9a1aaf1069db234290a95e4c5885263c12512968b9b0cc58ecb",  # XIP 25
}

# --- Distribution ----------------------------------------------------------
# Final 30% participation bucket from docs/treasury-snapshot-final.md.
POOL_WEI = 12049430118615795684  # 12.049430118615795684 ETH

# A provisional pool replaces the committed one and relaxes the finalizer's
# rubric-pin checks. Outputs of such a run are previews, never release files.
PROVISIONAL = bool(os.environ.get("REWARDS_POOL_WEI"))
if PROVISIONAL:
    POOL_WEI = int(os.environ["REWARDS_POOL_WEI"])


def _load_dotenv(path):
    """Minimal .env parser: KEY=VALUE lines, ignores comments/blanks."""
    env = {}
    if not os.path.exists(path):
        return env
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            env[key.strip()] = value.strip().strip('"').strip("'")
    return env


# Load repo-root .env, then the pipeline-local scripts/rewards/.env on top
# (the local one holds the mainnet endpoints and wins on conflict).
_ENV = _load_dotenv(os.path.join(REPO_ROOT, ".env"))
_ENV.update(_load_dotenv(os.path.join(os.path.dirname(__file__), ".env")))


def env(name, default=None):
    """Look up a config value: process env first, then .env files."""
    return os.environ.get(name) or _ENV.get(name) or default


# Mainnet RPC endpoints, in preference order. Infura first: its eth_getLogs is
# bounded by result count (~10k logs, handled by adaptive range-halving), so it
# scans wide block ranges. Alchemy's free tier caps eth_getLogs at a 10-BLOCK
# range — unusable for a full-history scan — so it's only a fallback (it does
# serve archive eth_getCode, but the deploy block is pinned above so that's moot).
# Returns (url, provider_name) so the manifest can record it.
_RPC_KEYS = [("INFURA_RPC", "infura"), ("ALCHEMY_RPC", "alchemy"),
             ("MAINNET_RPC_URL", "custom")]


def mainnet_rpc():
    for key, name in _RPC_KEYS:
        url = env(key)
        if url:
            return url, name
    raise SystemExit(
        "No mainnet RPC endpoint found. Set ALCHEMY_RPC / INFURA_RPC / "
        "MAINNET_RPC_URL in scripts/rewards/.env or the repo-root .env."
    )


def mainnet_rpc_url():
    return mainnet_rpc()[0]


def mainnet_rpc_provider():
    return mainnet_rpc()[1]


def timestamp_rpc_url():
    """Endpoint for the batched eth_getBlockByNumber backfill. Alchemy first:
    it serves large JSON-RPC batches cleanly, whereas Infura's free tier
    rate-limits individual batch elements. (No getLogs range limit applies here.)"""
    for key in ("ALCHEMY_RPC", "INFURA_RPC", "MAINNET_RPC_URL"):
        url = env(key)
        if url:
            return url
    return mainnet_rpc_url()


def ensure_dirs():
    for d in ALL_DIRS:
        os.makedirs(d, exist_ok=True)
