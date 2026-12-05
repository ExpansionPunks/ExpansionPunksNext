# Orchestrates the full participation-reward pipeline in order.
# Each Python/Node step is fail-closed: a non-zero exit aborts the run.
#
#   powershell -File scripts/rewards/run-all.ps1            # pin snapshot to latest
#   powershell -File scripts/rewards/run-all.ps1 -Block N   # pin to an explicit block
#
# Resumable: fetch_transfers continues from its cursor, so re-running after an
# interruption picks up where it left off. The scoring stages are deterministic.

param(
    [int]$Block = 0
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root

function Step($name, $cmd) {
    Write-Host ""
    Write-Host "==== $name ====" -ForegroundColor Cyan
    & $cmd
    if ($LASTEXITCODE -ne 0) {
        Write-Host "ABORT: '$name' failed (exit $LASTEXITCODE)" -ForegroundColor Red
        exit 1
    }
}

$blockArg = @()
if ($Block -gt 0) { $blockArg = @("--block", "$Block") }

Step "1a. fetch transfers" { python -u scripts/rewards/fetch_transfers.py @blockArg }
Step "1b. fetch votes"     { python -u scripts/rewards/fetch_votes.py }
Step "2a. build timeline"  { python scripts/rewards/build_timeline.py }
Step "2b. wallet metrics"  { python scripts/rewards/build_wallet_metrics.py }
Step "2.5 exploration"     { python scripts/rewards/explore_metrics.py }
Step "3. finalize rubric"  { python scripts/rewards/finalize_balanced.py }
Step "4a. merkle"          { node scripts/rewards/build-merkle.mjs }
Step "4b. manifest"        { python scripts/rewards/write_manifest.py }
Step "5.  tuner"           { python scripts/rewards/build_tuner.py }

Write-Host ""
Write-Host "Pipeline complete." -ForegroundColor Green
Write-Host "Review: .context/findings/participation-data-exploration-*.md" -ForegroundColor Green
Write-Host "Outputs: .context/data/rewards/output/ + manifest.json" -ForegroundColor Green
