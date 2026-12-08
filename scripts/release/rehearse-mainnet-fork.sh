#!/usr/bin/env bash
# Full-lifecycle rehearsal of the mainnet release on a local anvil fork. Nothing leaves this machine.
#
#   set -a; source .env; set +a; bash scripts/release/rehearse-mainnet-fork.sh
#
# Starts a fresh anvil fork at a pinned block and runs scripts/release/rehearse-lifecycle.mjs
# against it: pre-flight, the stand-in 2-of-3 sweep Safe, the rehearsal Merkle tree, the real
# DeployMainnet/VerifyMainnet commands (dry run, wrong key, front-run, deploy, rerun), treasury
# cleanup c1/c2 and INIT-01 through the real treasury Safe, real holder migrations, participation
# claims, time travel to the latch and the sweep, the adversarial checks, and a to-the-wei
# accounting from the distributor's logs. Each run starts from a clean fork, so reruns converge.
#
# REHEARSAL_BLOCK (default 26270000) and REHEARSAL_PORT (default 8546) override the defaults.
# Inputs: once release/mainnet-inputs.json is filled in, the run uses it and the published tree
# (.context/data/rewards/output/merkle.json, or REHEARSAL_TREE). REHEARSAL_INPUTS=<file> forces a
# filled inputs file. While the committed file holds zeros, the run builds its own inputs from the
# W4 provisional pools and a stand-in sweep Safe. The real sweep Safe must exist at the fork block.
# Output: test-output/rehearsal/{rehearsal.log,summary.md,summary.json,*.log}.
set -euo pipefail
cd "$(dirname "$0")/../.."

: "${MAINNET_RPC_URL:?load .env first}"
BLOCK="${REHEARSAL_BLOCK:-26270000}"
PORT="${REHEARSAL_PORT:-8546}"
RPC="http://127.0.0.1:${PORT}"
OUT="test-output/rehearsal"

if cast block-number --rpc-url "$RPC" >/dev/null 2>&1; then
  echo "REHEARSAL FAILED: port $PORT already serves an RPC; stop it or set REHEARSAL_PORT" >&2
  exit 1
fi
mkdir -p "$OUT"
forge build >/dev/null

anvil --fork-url "$MAINNET_RPC_URL" --fork-block-number "$BLOCK" --port "$PORT" --auto-impersonate --silent \
  --retries 10 --fork-retry-backoff 2000 --timeout 120000 &
ANVIL_PID=$!
trap 'kill $ANVIL_PID 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do cast block-number --rpc-url "$RPC" >/dev/null 2>&1 && break; sleep 1; done
[ "$(cast chain-id --rpc-url "$RPC")" = "1" ] || { echo "REHEARSAL FAILED: anvil fork must keep chain id 1" >&2; exit 1; }

node scripts/release/rehearse-lifecycle.mjs "$RPC" "$BLOCK" "$OUT" 2>&1 | tee "$OUT/rehearsal.log"
