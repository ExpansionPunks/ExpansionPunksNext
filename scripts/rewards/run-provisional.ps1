# Builds the provisional participation-reward preview for the holder reward checker.
# Production caches, output/ and manifest.json are read but never written.
#
#   powershell -File scripts/rewards/run-provisional.ps1                 # retaken variant at the latest finalized block
#   powershell -File scripts/rewards/run-provisional.ps1 -Block 26270000 # reproduce a given retaken block
#
# Two variants, both on the published rubric v1 and exclusions v1:
#   published-cutoff  scoring at the published cutoff 25,529,960 (the web default)
#   retaken-<block>   ownership history extended to <block>, for comparison
# This historical model predates the final pools in docs/treasury-snapshot-final.md.

param(
    [string]$Block = "finalized",
    [string]$OutRoot = ".context/data/rewards/provisional-2026-10-25",
    [string]$EthBalance = "15.560153760969634885",
    [string]$WethBalance = "22.578934054875355968",
    [string]$UsdcQuoteEth = "11.462918037972892469",
    [string]$CoreLiquidEth = "49.602005853817883322",
    [string]$Xip24Eth = "10",
    [int]$TreasuryBlock = 26268728,
    [string]$TreasuryTime = "2026-10-25T09:14:59Z",
    [string]$TreasurySource = "Ethereum mainnet block 26268728, provisional treasury valuation on 2026-10-25"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$py = @("-I", "-u")

# Distinct parameter names: scriptblocks run with dynamic scope, so a `$name`
# here would shadow Build-Variant's `$name` inside the step body.
function Step($stepLabel, $stepBody) {
    Write-Host ""
    Write-Host "==== $stepLabel ====" -ForegroundColor Cyan
    & $stepBody
    if ($LASTEXITCODE -ne 0) {
        Write-Host "ABORT: '$stepLabel' failed (exit $LASTEXITCODE)" -ForegroundColor Red
        exit 1
    }
}

function Clear-RewardsEnv {
    Remove-Item Env:REWARDS_DATA_ROOT, Env:REWARDS_OUTPUT_DIR, Env:REWARDS_POOL_WEI,
        Env:ALLOCATIONS_PATH, Env:MERKLE_OUT_PATH -ErrorAction SilentlyContinue
}

function Build-Variant($name, $dataRoot) {
    $dir = Join-Path $OutRoot $name
    $env:REWARDS_OUTPUT_DIR = Join-Path $dir "output"
    $env:ALLOCATIONS_PATH = Join-Path $dir "output/allocations.json"
    $env:MERKLE_OUT_PATH = Join-Path $dir "output/merkle.json"
    if ($dataRoot) { $env:REWARDS_DATA_ROOT = $dataRoot } else { Remove-Item Env:REWARDS_DATA_ROOT -ErrorAction SilentlyContinue }
    Step "$name finalize" { python @py scripts/rewards/finalize_balanced.py }
    Step "$name merkle"   { node scripts/rewards/build-merkle.mjs }
    Step "$name preview"  { python @py scripts/rewards/provisional.py preview --pools $pools --merkle $env:MERKLE_OUT_PATH --variant $name --out (Join-Path $dir "preview") }
}

Clear-RewardsEnv
New-Item -ItemType Directory -Force $OutRoot | Out-Null
$pools = Join-Path $OutRoot "pools.json"

Step "pools" { python @py scripts/rewards/provisional.py pools --asset "ETH=$EthBalance" --asset "WETH=$WethBalance" --asset "USDC_quote=$UsdcQuoteEth" --core-liquid-eth $CoreLiquidEth --xip24-eth $Xip24Eth --source $TreasurySource --treasury-block $TreasuryBlock --treasury-time $TreasuryTime --out $pools }
$env:REWARDS_POOL_WEI = (Get-Content $pools -Raw | ConvertFrom-Json).participationTotalWei

Build-Variant "published-cutoff" $null

# Retaken: seed from the published caches, then extend transfers and votes.
$staging = Join-Path $OutRoot "retaken-staging"
if ($Block -ne "finalized") { $staging = Join-Path $OutRoot "retaken-$Block" }
$env:REWARDS_DATA_ROOT = $staging
Step "retaken seed"      { python @py scripts/rewards/provisional.py seed }
Step "retaken transfers" { python @py scripts/rewards/fetch_transfers.py --extend-to $Block }
$pinned = (Get-Content (Join-Path $staging "raw/cursor.json") -Raw | ConvertFrom-Json).snapshot_block
$retaken = Join-Path $OutRoot "retaken-$pinned"
if ($staging -ne $retaken) {
    if (Test-Path $retaken) { Remove-Item -Recurse -Force $retaken -Confirm:$false }
    Move-Item $staging $retaken
}
$env:REWARDS_DATA_ROOT = $retaken
Step "retaken votes"     { python @py scripts/rewards/fetch_votes.py }
Step "retaken timeline"  { python @py scripts/rewards/build_timeline.py }
Step "retaken metrics"   { python @py scripts/rewards/build_wallet_metrics.py }
Build-Variant "retaken-$pinned" $retaken

Clear-RewardsEnv
Step "compare" { python @py scripts/rewards/provisional.py compare --set "release-candidate-13.3717=.context/data/rewards/output/allocations.json" --set "published-cutoff=$OutRoot/published-cutoff/output/allocations.json" --set "retaken-$pinned=$retaken/output/allocations.json" --metrics "$retaken/derived/wallet-metrics.json" --metrics-for "retaken-$pinned" --out "$OutRoot/comparison.json" }

Write-Host ""
Write-Host "Provisional preview complete. Web default: $OutRoot/published-cutoff/preview/" -ForegroundColor Green
