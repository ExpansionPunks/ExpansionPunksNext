"""Build a side-by-side participation reward rubric comparison dashboard."""

import html
import json
import math
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(__file__))
import allocate
import common
import config
import score

POOL_WEI = config.POOL_WEI
POOL_ETH = POOL_WEI / 1e18
BASE_POOL_ETH = 17.8289
MINTABLE_SUPPLY = 9995
BASE_PER_PUNK = BASE_POOL_ETH / MINTABLE_SUPPLY
REFERENCE_WALLET = "0x6d8dec3fd68d94a7189a98346ea52b4d32e00012"
OUT = os.path.join(config.OUTPUT_DIR, "rubric-models.html")

MODELS = [
    {
        "id": "baseline",
        "name": "Current draft",
        "tag": "REFERENCE",
        "summary": "The existing additive rubric, linear allocation, and no payout floor.",
        "philosophy": "Shows where we are starting. Ownership prevalence determines almost all economic weight.",
        "shares": {"loyalty": 97.3, "governance": 2.7, "overlap": 0},
        "floor": 0,
        "history": 0,
        "eligibility": "Any positive draft score",
    },
    {
        "id": "broad",
        "name": "Broad thank-you",
        "tag": "BREADTH",
        "summary": "Maximizes breadth: durable ownership leads, with a small protected governance budget.",
        "philosophy": "Favor broad historical inclusion while avoiding a second purely per-token distribution.",
        "shares": {"loyalty": 90, "governance": 10, "overlap": 0},
        "floor": 0.001,
        "history": 0,
        "eligibility": "Any loyalty or governance signal",
    },
    {
        "id": "balanced",
        "name": "Balanced participation",
        "tag": "RECOMMENDED",
        "summary": "A protected governance budget and meaningful overlap reward, while loyalty remains the majority.",
        "philosophy": "Treat long-term holding and active governance as separate forms of contribution.",
        "shares": {"loyalty": 75, "governance": 20, "overlap": 5},
        "floor": 0.002,
        "history": 30,
        "eligibility": "30-day history, plus loyalty or governance",
    },
    {
        "id": "signal",
        "name": "High-signal cohort",
        "tag": "SELECTIVE",
        "summary": "Restricts eligibility to durable loyalty or meaningful governance and pays a narrower cohort more.",
        "philosophy": "Participation should mean more than having passed through the collection once.",
        "shares": {"loyalty": 50, "governance": 35, "overlap": 15},
        "floor": 0.003,
        "history": 30,
        "eligibility": "Bear/since-mint, 2+ votes, authorship, or year-spanning governance",
    },
]


def loyalty_score(r):
    pts = 0.0
    if r.get("mintedCount", 0) > 0:
        pts += 75
    pts += min(r.get("mintedCount", 0) * 2, 100)
    pts += min(r.get("tokenDaysHeld_adj", 0) * 0.03, 200)
    if r.get("isDiamondHand"):
        pts += 100
    hold = r.get("longestSingleHoldDays", 0)
    pts += 75 if hold >= 365 else 0
    pts += 75 if hold >= 730 else 0
    pts += 75 if hold >= 1095 else 0
    if r.get("stillHoldingSinceMint"):
        pts += 350
    if r.get("heldThroughBear"):
        pts += 150
    return pts


def governance_score(r):
    votes = r.get("proposalsVoted", 0)
    pts = 0.0
    pts += 100 if votes >= 1 else 0
    pts += 100 if votes >= 3 else 0
    pts += 100 if votes >= 7 else 0
    pts += 100 if votes >= 12 else 0
    pts += r.get("voteRate", 0) * 300
    pts += min(r.get("proposalsAuthored", 0) * 250, 750)
    pts += 150 if r.get("governanceSpanDays", 0) >= 365 else 0
    pts += min(r.get("contentiousVoteCredit", 0) * 50, 200)
    return pts


def split_component(scores, amount):
    active = {w: math.sqrt(v) for w, v in scores.items() if v > 0}
    total = sum(active.values())
    if not total:
        return {}
    return {w: amount * v / total for w, v in active.items()}


def floor_allocations(amounts, floor):
    amounts = dict(amounts)
    initial = len(amounts)
    if floor <= 0:
        return amounts, 0
    while amounts:
        below = [w for w, v in amounts.items() if v < floor]
        if not below or len(below) == len(amounts):
            break
        for w in below:
            amounts.pop(w)
        scale = POOL_ETH / sum(amounts.values())
        amounts = {w: v * scale for w, v in amounts.items()}
    return amounts, initial - len(amounts)


def gini(values):
    values = sorted(values)
    n = len(values)
    total = sum(values)
    if not values or total == 0:
        return 0
    return 2 * sum((i + 1) * v for i, v in enumerate(values)) / (n * total) - (n + 1) / n


def summarize(model, metrics, exclusions, rubric):
    eligible = {}
    loyalty = {}
    governance = {}
    overlap = {}

    if model["id"] == "baseline":
        points = {}
        for w, r in metrics.items():
            if w in exclusions:
                continue
            base, _, _ = score.score_wallet(r, rubric["rules"])
            factor, _ = score.eval_multipliers(r, rubric.get("multipliers", []))
            if base * factor >= rubric.get("eligibility", {}).get("min_points", 1):
                points[w] = base * factor
        wei, meta = allocate.allocate(points, POOL_WEI, "linear", 0.5, 0)
        amounts = {w: v / 1e18 for w, v in wei.items()}
        pruned = len(meta["pruned"])
    else:
        for w, r in metrics.items():
            if w in exclusions:
                continue
            if r.get("historySpanDays", 0) < model["history"]:
                continue
            ls = loyalty_score(r)
            gs = governance_score(r)
            if model["id"] == "signal":
                high = (
                    r.get("heldThroughBear")
                    or r.get("stillHoldingSinceMint")
                    or r.get("proposalsVoted", 0) >= 2
                    or r.get("proposalsAuthored", 0) > 0
                    or r.get("governanceSpanDays", 0) >= 365
                )
                if not high:
                    continue
            elif ls <= 0 and gs <= 0:
                continue
            eligible[w] = True
            if ls > 0:
                loyalty[w] = ls
            if gs > 0:
                governance[w] = gs
            if ls > 0 and gs > 0 and r.get("longestSingleHoldDays", 0) >= 365:
                overlap[w] = math.sqrt(ls * gs)

        amounts = {}
        for name, scores in (("loyalty", loyalty), ("governance", governance), ("overlap", overlap)):
            part = split_component(scores, POOL_ETH * model["shares"][name] / 100)
            for w, value in part.items():
                amounts[w] = amounts.get(w, 0) + value
        amounts, pruned = floor_allocations(amounts, model["floor"])

    base_amounts = {
        w: r.get("currentHoldings", 0) * BASE_PER_PUNK
        for w, r in metrics.items()
        if r.get("currentHoldings", 0) > 0
    }
    combined_amounts = dict(base_amounts)
    for w, value in amounts.items():
        combined_amounts[w] = combined_amounts.get(w, 0) + value

    def make_view(view_amounts):
        ranked = sorted(view_amounts.items(), key=lambda x: (-x[1], x[0]))
        vals = [v for _, v in ranked]
        median = statistics.median(vals)
        running = 0
        nakamoto = 0
        view_total = sum(vals)
        for value in vals:
            running += value
            nakamoto += 1
            if running > view_total / 2:
                break

        cohorts = {}
        tests = {
            "Current holders": lambda r: r.get("currentHoldings", 0) > 0,
            "Former holders": lambda r: r.get("currentHoldings", 0) == 0 and r.get("hasOwnership"),
            "Governance": lambda r: r.get("proposalsVoted", 0) > 0 or r.get("proposalsAuthored", 0) > 0,
            "Since mint": lambda r: r.get("stillHoldingSinceMint"),
            "Bear holders": lambda r: r.get("heldThroughBear"),
        }
        for label, fn in tests.items():
            members = [(w, v) for w, v in ranked if fn(metrics.get(w, {}))]
            cohort_eth = sum(v for _, v in members)
            cohorts[label] = {
                "wallets": len(members),
                "eth": round(cohort_eth, 6),
                "share": round(100 * cohort_eth / view_total, 2) if view_total else 0,
            }

        bins = [
            ("<0.002", 0, 0.002), ("0.002-0.003", 0.002, 0.003),
            ("0.003-0.005", 0.003, 0.005), ("0.005-0.010", 0.005, 0.010),
            ("0.010-0.025", 0.010, 0.025), ("0.025-0.050", 0.025, 0.050),
            ("0.050+", 0.050, float("inf")),
        ]
        histogram = [
            {"label": label, "count": sum(1 for v in vals if lo <= v < hi)}
            for label, lo, hi in bins
        ]
        top = []
        for w, value in ranked[:15]:
            r = metrics[w]
            top.append({
                "address": w, "eth": round(value, 6),
                "participation": round(amounts.get(w, 0), 6),
                "base": round(base_amounts.get(w, 0), 6),
                "held": r.get("currentHoldings", 0),
                "days": round(r.get("longestSingleHoldDays", 0)),
                "votes": r.get("proposalsVoted", 0),
                "mint": bool(r.get("stillHoldingSinceMint")),
                "bear": bool(r.get("heldThroughBear")),
            })
        return {
            "stats": {
                "recipients": len(ranked), "pruned": pruned,
                "minimum": round(min(vals), 6), "median": round(median, 6),
                "maximum": round(max(vals), 6), "ratio": round(max(vals) / median, 2),
                "gini": round(gini(vals), 3), "nakamoto": nakamoto,
                "top10share": round(100 * sum(vals[:max(1, len(vals) // 10)]) / view_total, 2),
                "total": round(view_total, 6),
            },
            "cohorts": cohorts, "histogram": histogram, "top": top,
            "reference": {
                "address": REFERENCE_WALLET,
                "eth": round(view_amounts.get(REFERENCE_WALLET, 0), 6),
                "participation": round(amounts.get(REFERENCE_WALLET, 0), 6),
                "base": round(base_amounts.get(REFERENCE_WALLET, 0), 6),
                "held": metrics.get(REFERENCE_WALLET, {}).get("currentHoldings", 0),
                "votes": metrics.get(REFERENCE_WALLET, {}).get("proposalsVoted", 0),
            },
        }

    views = {
        "participation": make_view(amounts),
        "base": make_view(base_amounts),
        "combined": make_view(combined_amounts),
    }
    return {
        **model,
        "stats": views["participation"]["stats"],
        "cohorts": views["participation"]["cohorts"],
        "histogram": views["participation"]["histogram"],
        "top": views["participation"]["top"],
        "views": views,
    }


def build():
    metrics = common.read_json(config.WALLET_METRICS_JSON)
    rubric = common.read_json(config.RUBRIC_JSON)
    exclusions_data = common.read_json(config.EXCLUSIONS_JSON, default={"exclusions": []})
    exclusions = {
        common.norm_addr(x["address"])
        for x in exclusions_data["exclusions"]
        if not x["address"].startswith("TODO_RESOLVE")
    }
    models = []
    shadow_exclusions = set(exclusions)
    shadow_exclusions.discard(REFERENCE_WALLET)
    for model in MODELS:
        actual = summarize(model, metrics, exclusions, rubric)
        shadow = summarize(model, metrics, shadow_exclusions, rubric)
        what_if = shadow["views"]["participation"]["reference"]["eth"]
        for view_name in ("participation", "base", "combined"):
            actual["views"][view_name]["reference"]["whatifParticipation"] = what_if
        models.append(actual)
    payload = {
        "snapshotBlock": (common.read_json(config.CURSOR_JSON) or {}).get("snapshot_block"),
        "poolEth": POOL_ETH,
        "models": models,
    }

    page = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Participation rubric models</title>
<style>
:root{--amber:#ffbf00;--paper:#fffaf0;--ink:#171717;--blue:#2864ff;--green:#00a878;--magenta:#d124c8;--muted:#665f51;--line:#1d1d1d}
*{box-sizing:border-box}body{margin:0;background:var(--amber);color:var(--ink);font-family:Arial,Helvetica,sans-serif;letter-spacing:0}
main{max-width:1540px;margin:0 auto;padding:24px}.shell{background:#ffe49a;border:3px solid var(--line);box-shadow:8px 8px 0 var(--line);padding:20px}
header{display:flex;justify-content:space-between;gap:24px;align-items:flex-end;border-bottom:3px solid var(--line);padding-bottom:16px}
h1,h2,h3,p{margin:0}h1{font-size:32px;line-height:1}header p{max-width:650px;font-weight:700;color:#4d4639}
.eyebrow,.tag{font-size:11px;font-weight:900;text-transform:uppercase}.eyebrow{margin-bottom:8px}.model-tabs{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:16px 0}
.model-tab{appearance:none;text-align:left;background:var(--paper);border:2px solid var(--line);padding:12px;min-height:88px;font:inherit;cursor:pointer}
.model-tab[aria-selected=true]{background:var(--ink);color:var(--paper);transform:translateY(-2px);box-shadow:4px 4px 0 var(--amber)}
.view-toggle{display:flex;justify-content:flex-end;gap:0;margin:-4px 0 12px}.view-toggle button{background:var(--paper);border:2px solid var(--line);padding:8px 12px;font:inherit;font-size:12px;font-weight:900;cursor:pointer}.view-toggle button+button{border-left:0}.view-toggle button[aria-selected=true]{background:var(--amber)}
.model-tab strong,.model-tab span{display:block}.model-tab strong{font-size:15px;margin:5px 0}.model-tab span:last-child{font-size:12px;line-height:1.3}
.compare{width:100%;border-collapse:collapse;background:var(--paper);margin-bottom:16px}.compare th,.compare td{border:2px solid var(--line);padding:9px;text-align:right;font-size:12px}.compare th:first-child,.compare td:first-child{text-align:left}.compare .recommended{background:#fff0ad}
.glossary{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:-4px 0 16px}.glossary>div{border-left:6px solid var(--magenta);background:var(--paper);padding:10px 12px}.glossary strong,.glossary span{display:block}.glossary strong{font-size:12px;text-transform:uppercase;margin-bottom:4px}.glossary span{font-size:12px;line-height:1.4;color:#3e392f}
.detail{display:grid;grid-template-columns:1.05fr 1fr;gap:16px}.panel{background:var(--paper);border:2px solid var(--line);padding:16px}.panel h2{font-size:18px;margin-bottom:12px}
.statrow{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px}.stat{border-left:6px solid var(--blue);padding:8px;background:#eef3ff}.stat label,.stat strong{display:block}.stat label{font-size:10px;font-weight:900;text-transform:uppercase}.stat strong{font-size:22px;margin-top:5px}
.budget{height:30px;border:2px solid var(--line);display:flex;margin:8px 0 12px}.budget span{display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:900;overflow:hidden;white-space:nowrap}.loyalty{background:#bfd1ff}.governance{background:#bdebdc}.overlap{background:#f1c3ee}
.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:11px;font-weight:800}.swatch{display:inline-block;width:10px;height:10px;border:1px solid var(--line);margin-right:4px}
.copy{font-size:13px;line-height:1.45;margin:10px 0;color:#3e392f}.ruleline{font-size:12px;font-weight:800;border-top:1px solid #b9ad92;padding:8px 0}
.chart-row{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:16px}.bars{display:grid;gap:7px}.barline{display:grid;grid-template-columns:95px 1fr 52px;gap:8px;align-items:center;font-size:11px;font-weight:800}.track{height:18px;background:#eee5d3;border:1px solid var(--line)}.fill{height:100%;background:var(--blue)}
.cohort .fill{background:var(--green)}table.top{width:100%;border-collapse:collapse;font-size:11px}.top th,.top td{border-bottom:1px solid #b9ad92;padding:7px 5px;text-align:right}.top th:first-child,.top td:first-child{text-align:left}.addr{font-family:monospace}
.reference-row{background:#fff0ad;font-weight:900}.reference-row .whatif{background:#f1c3ee}.reference-row td:first-child:after{content:"  YOUR WALLET";font-family:Arial,Helvetica,sans-serif;font-size:9px;margin-left:6px}
.yes{font-weight:900;color:#087a59}.no{color:#8a8070}.model-note{background:var(--amber);border:2px solid var(--line);padding:10px;font-size:12px;font-weight:900;margin-top:12px}
@media(max-width:900px){.glossary{grid-template-columns:1fr}.model-tabs{grid-template-columns:1fr 1fr}.detail,.chart-row{grid-template-columns:1fr}.statrow{grid-template-columns:1fr 1fr}header{align-items:flex-start;flex-direction:column}.compare{display:block;overflow-x:auto}}
</style>
</head>
<body>
<main><div class="shell">
<header><div><div class="eyebrow">XIP 25 participation reward</div><h1>Rubric model comparison</h1></div><p>31.2006 ETH modeled: 17.8289 ETH base plus 13.3717 ETH participation. Values remain provisional.</p></header>
<div class="model-tabs" id="tabs"></div>
<div class="view-toggle" id="viewToggle" aria-label="Reward view"></div>
<div style="overflow-x:auto"><table class="compare" id="compare"></table></div>
<div class="glossary"><div><strong>Gini</strong><span>How unevenly rewards are distributed. 0 means every recipient gets the same amount; 1 means one wallet receives everything. Lower is more even.</span></div><div><strong>51% coefficient</strong><span>The fewest top-paid wallets needed to exceed 51% of the selected reward pool. Higher means rewards are spread across more wallets. This is a distribution diagnostic, not a contract-security threshold.</span></div></div>
<section class="detail">
<div class="panel">
<h2 id="modelName"></h2><p class="copy" id="modelSummary"></p>
<div class="statrow" id="stats"></div>
<div id="budgetArea"><h3>Protected participation budgets</h3><div class="budget" id="budget"></div><div class="legend"><span><i class="swatch loyalty"></i>Loyalty</span><span><i class="swatch governance"></i>Governance</span><span><i class="swatch overlap"></i>Overlap</span></div></div>
<p class="copy" id="philosophy"></p>
<div class="ruleline"><strong>Eligibility:</strong> <span id="eligibility"></span></div>
<div class="ruleline"><strong>Payout floor:</strong> <span id="floor"></span></div>
<div class="model-note" id="note"></div>
</div>
<div class="panel"><h2>Payout distribution</h2><div class="bars" id="histogram"></div></div>
</section>
<section class="chart-row">
<div class="panel cohort"><h2>Who receives the pool</h2><div class="bars" id="cohorts"></div></div>
<div class="panel"><h2>Top 15 recipients</h2><table class="top" id="top"></table></div>
</section>
</div></main>
<script>
const DATA=/*__DATA__*/;
let active="balanced";
let view="combined";
const fmt=n=>Number(n).toLocaleString();
const eth=n=>Number(n).toFixed(4)+" ETH";
function model(){return DATA.models.find(x=>x.id===active)}
function renderTabs(){
 const host=document.getElementById("tabs");
 host.innerHTML=DATA.models.map(m=>"<button class='model-tab' data-id='"+m.id+"' aria-selected='"+(m.id===active)+"'><span class='tag'>"+m.tag+"</span><strong>"+m.name+"</strong><span>"+m.summary+"</span></button>").join("");
 host.querySelectorAll("button").forEach(b=>b.onclick=()=>{active=b.dataset.id;render()});
}
function renderViewToggle(){
 const labels={combined:"Combined",participation:"Participation",base:"Base reward"};
 const host=document.getElementById("viewToggle");
 host.innerHTML=Object.keys(labels).map(k=>"<button data-view='"+k+"' aria-selected='"+(k===view)+"'>"+labels[k]+"</button>").join("");
 host.querySelectorAll("button").forEach(b=>b.onclick=()=>{view=b.dataset.view;render()});
}
function renderCompare(){
 const keys=[["recipients","Recipients",fmt],["total","Total pool",eth],["median","Median",eth],["maximum","Maximum",eth],["gini","Gini",n=>Number(n).toFixed(3)],["nakamoto","51% coefficient",fmt]];
 let out="<thead><tr><th>Measure</th>"+DATA.models.map(m=>"<th class='"+(m.id==="balanced"?"recommended":"")+"'>"+m.name+"</th>").join("")+"</tr></thead><tbody>";
 keys.forEach(k=>{out+="<tr><td>"+k[1]+"</td>"+DATA.models.map(m=>{const s=m.views[view].stats;return "<td class='"+(m.id==="balanced"?"recommended":"")+"'>"+k[2](s[k[0]])+"</td>"}).join("")+"</tr>"});
 document.getElementById("compare").innerHTML=out+"</tbody>";
}
function render(){
 renderTabs(); renderViewToggle(); renderCompare();
 const m=model(),v=m.views[view],s=v.stats;
 document.getElementById("modelName").textContent=m.name+" - "+(view==="combined"?"combined rewards":view==="base"?"base reward":"participation");
 document.getElementById("modelSummary").textContent=view==="base"?"The base reward follows each of the 9,995 valid punks and is identical across rubric models.":m.summary;
 document.getElementById("philosophy").textContent=m.philosophy;
 document.getElementById("eligibility").textContent=m.eligibility;
 document.getElementById("floor").textContent=m.floor?m.floor.toFixed(3)+" ETH":"None";
 document.getElementById("budgetArea").style.display=view==="base"?"none":"block";
 document.getElementById("note").textContent=view==="combined"?"Combined view uses current ownership as a wallet-level proxy. Participation exclusions do not remove a punk's base reward.":view==="base"?"Base estimate: "+DATA.basePerPunk.toFixed(6)+" ETH per valid punk.":"Participation-only view keeps the formula author and DAO Safe excluded.";
 const stats=[["Recipients",fmt(s.recipients)],["Total",eth(s.total)],["Median",eth(s.median)],["Maximum",eth(s.maximum)]];
 document.getElementById("stats").innerHTML=stats.map(x=>"<div class='stat'><label>"+x[0]+"</label><strong>"+x[1]+"</strong></div>").join("");
 document.getElementById("budget").innerHTML=["loyalty","governance","overlap"].map(k=>"<span class='"+k+"' style='width:"+m.shares[k]+"%'>"+m.shares[k]+"%</span>").join("");
 const max=Math.max(...v.histogram.map(x=>x.count),1);
 document.getElementById("histogram").innerHTML=v.histogram.map(x=>"<div class='barline'><span>"+x.label+" ETH</span><div class='track'><div class='fill' style='width:"+(100*x.count/max)+"%'></div></div><span>"+fmt(x.count)+"</span></div>").join("");
 const cohorts=Object.entries(v.cohorts),cm=Math.max(...cohorts.map(x=>x[1].share),1);
 document.getElementById("cohorts").innerHTML=cohorts.map(x=>"<div class='barline'><span>"+x[0]+"</span><div class='track'><div class='fill' style='width:"+(100*x[1].share/cm)+"%'></div></div><span>"+x[1].share.toFixed(1)+"%</span></div>").join("");
 let top="<thead><tr><th>Wallet</th><th>Total</th><th>Participation</th><th>What-if P</th><th>Base</th><th>Held</th><th>Votes</th></tr></thead><tbody>";
 const ref=v.reference; top+="<tr class='reference-row'><td class='addr'>"+ref.address.slice(0,6)+"..."+ref.address.slice(-4)+"</td><td>"+ref.eth.toFixed(4)+"</td><td>"+ref.participation.toFixed(4)+"</td><td class='whatif'>"+ref.whatifParticipation.toFixed(4)+"</td><td>"+ref.base.toFixed(4)+"</td><td>"+ref.held+"</td><td>"+ref.votes+"</td></tr>";
 top+=v.top.filter(x=>x.address!==ref.address).map(x=>"<tr><td class='addr'>"+x.address.slice(0,6)+"..."+x.address.slice(-4)+"</td><td>"+x.eth.toFixed(4)+"</td><td>"+x.participation.toFixed(4)+"</td><td>-</td><td>"+x.base.toFixed(4)+"</td><td>"+x.held+"</td><td>"+x.votes+"</td></tr>").join("");
 document.getElementById("top").innerHTML=top+"</tbody>";
}
render();
</script>
</body></html>"""
    page = page.replace("/*__DATA__*/", json.dumps(payload, separators=(",", ":")))
    os.makedirs(config.OUTPUT_DIR, exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    print(f"  wrote {OUT} ({len(page) / 1024:.1f} KB, {len(models)} models)")


if __name__ == "__main__":
    build()
