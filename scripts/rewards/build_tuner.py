"""Build a self-contained interactive HTML rubric tuner from real data.

Embeds the per-wallet metrics (only the fields the rubric rules reference) plus
the current rubric, then ships a browser tool that re-scores all wallets live as
you drag the point-value knobs: distribution histogram, recipients, average /
median per wallet, top-10, category + governance shares, concentration (Gini).
Export downloads a tuned rubric.json that drops straight into score.py.

Read-only on the data; all recomputation happens in-browser.

Usage: python scripts/rewards/build_tuner.py
Output: .context/data/rewards/output/rubric-tuner.html  (open in a browser)
"""

import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import config  # noqa: E402
import common  # noqa: E402

OUT_HTML = os.path.join(config.OUTPUT_DIR, "rubric-tuner.html")

# Fields surfaced for display in the top-10 table beyond the rule fields.
DISPLAY_EXTRA = ["currentHoldings", "distinctTokensEverHeld", "mintedCount",
                 "proposalsVoted", "tenureDays"]


def resolved_exclusions():
    data = common.read_json(config.EXCLUSIONS_JSON, default={"exclusions": []})
    return [common.norm_addr(e["address"]) for e in data["exclusions"]
            if not e["address"].startswith("TODO_RESOLVE")]


def build():
    metrics = common.read_json(config.WALLET_METRICS_JSON)
    if metrics is None:
        sys.exit("ERROR: no wallet-metrics.json -- run build_wallet_metrics.py first.")
    rubric = common.read_json(config.RUBRIC_JSON)
    if rubric is None:
        sys.exit("ERROR: no rubric.json.")

    rule_fields = [r["field"] for r in rubric["rules"] if r.get("field")]
    mult_fields = [c["field"] for m in rubric.get("multipliers", [])
                   for c in m["when"]]
    fields = list(dict.fromkeys(
        rule_fields + mult_fields + ["historySpanDays"] + DISPLAY_EXTRA))

    def val(rec, f):
        v = rec.get(f, 0)
        if isinstance(v, bool):
            return 1 if v else 0
        if v is None:
            return 0
        return round(v, 4) if isinstance(v, float) else v

    rows = []
    for w, rec in metrics.items():
        rows.append([w] + [val(rec, f) for f in fields])

    payload = {
        "fields": fields,
        "rows": rows,
        "rubric": rubric,
        "poolEth": config.POOL_WEI / 1e18,
        "poolWei": str(config.POOL_WEI),
        "exclusions": resolved_exclusions(),
        "snapshotBlock": (common.read_json(config.CURSOR_JSON) or {}).get("snapshot_block"),
    }

    html = HTML_TEMPLATE.replace("/*__DATA__*/null", json.dumps(payload))
    os.makedirs(config.OUTPUT_DIR, exist_ok=True)
    with open(OUT_HTML, "w", encoding="utf-8", newline="\n") as f:
        f.write(html)
    size_mb = os.path.getsize(OUT_HTML) / 1e6
    print(f"  wrote {OUT_HTML} ({size_mb:.1f} MB, {len(rows)} wallets, "
          f"{len(rubric['rules'])} rules)")
    print("  open it in a browser; tune; click Export to download a rubric.json")


HTML_TEMPLATE = r"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Participation rubric tuner</title>
<style>
  :root {
    --bg:#0e0f13; --panel:#171922; --panel2:#1f222e; --line:#2b2f3d;
    --ink:#e7e9ef; --dim:#9aa0b0; --amber:#ffbf00; --gov:#e0529c;
    --hold:#4f9ad8; --loya:#9b6dd6; --mint:#3fc78a; --other:#777;
  }
  * { box-sizing:border-box; }
  body { margin:0; font:14px/1.45 ui-sans-serif,system-ui,Segoe UI,Roboto,sans-serif;
    background:var(--bg); color:var(--ink); }
  h1 { font-size:16px; margin:0; letter-spacing:.2px; }
  h2 { font-size:12px; text-transform:uppercase; letter-spacing:.08em;
    color:var(--dim); margin:0 0 8px; font-weight:600; }
  .mono { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
  header { display:flex; align-items:center; gap:14px; padding:12px 18px;
    border-bottom:1px solid var(--line); background:var(--panel); position:sticky; top:0; z-index:5; }
  header .tag { color:var(--amber); font-weight:700; }
  header .meta { color:var(--dim); font-size:12px; margin-left:auto; }
  .layout { display:grid; grid-template-columns:340px 1fr; min-height:calc(100vh - 49px); }
  aside { border-right:1px solid var(--line); background:var(--panel);
    overflow-y:auto; max-height:calc(100vh - 49px); padding:14px; }
  main { padding:18px; overflow-y:auto; max-height:calc(100vh - 49px); }
  .cat { margin-bottom:14px; border:1px solid var(--line); border-radius:8px; overflow:hidden; }
  .cat>.hd { padding:7px 10px; font-weight:600; font-size:12px; display:flex; gap:8px; align-items:center;
    background:var(--panel2); text-transform:uppercase; letter-spacing:.06em; }
  .dot { width:9px; height:9px; border-radius:50%; }
  .rule { padding:8px 10px; border-top:1px solid var(--line); }
  .rule .rn { font-size:12px; color:var(--ink); margin-bottom:2px; }
  .rule .rd { font-size:11px; color:var(--dim); margin-bottom:6px; }
  .knobs { display:flex; gap:10px; flex-wrap:wrap; }
  .knob { display:flex; flex-direction:column; gap:2px; }
  .knob label { font-size:10px; color:var(--dim); text-transform:uppercase; letter-spacing:.04em; }
  .knob input { width:78px; background:#0c0d11; border:1px solid var(--line); color:var(--ink);
    border-radius:5px; padding:4px 6px; font-family:ui-monospace,monospace; font-size:12px; }
  .knob input:focus { outline:1px solid var(--amber); border-color:var(--amber); }
  .tip { display:inline-flex; align-items:center; justify-content:center; width:13px; height:13px;
    border-radius:50%; background:#2b2f3d; color:var(--dim); font-size:9px; font-weight:700;
    cursor:help; margin-left:4px; vertical-align:middle; }
  .tip:hover { background:var(--amber); color:#1a1505; }
  #tooltip { position:fixed; display:none; max-width:268px; background:#0c0d11; border:1px solid var(--amber);
    border-radius:7px; padding:9px 11px; font-size:11.5px; line-height:1.5; color:var(--ink);
    z-index:100; box-shadow:0 10px 28px rgba(0,0,0,.6); pointer-events:none; text-transform:none;
    letter-spacing:0; font-weight:400; }
  #tooltip b { color:var(--amber); }
  .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; margin-bottom:16px; }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:9px; padding:12px 14px; }
  .card .k { font-size:11px; color:var(--dim); text-transform:uppercase; letter-spacing:.05em; }
  .card .v { font-size:22px; font-weight:700; margin-top:3px; font-family:ui-monospace,monospace; }
  .card .s { font-size:11px; color:var(--dim); margin-top:2px; }
  .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:16px; }
  .panel { background:var(--panel); border:1px solid var(--line); border-radius:9px; padding:14px; }
  canvas { width:100%; display:block; }
  table { width:100%; border-collapse:collapse; font-size:12px; }
  th,td { text-align:right; padding:5px 8px; border-bottom:1px solid var(--line); }
  th:first-child,td:first-child { text-align:left; }
  th { color:var(--dim); font-weight:600; font-size:11px; text-transform:uppercase; letter-spacing:.04em; }
  td.addr { font-family:ui-monospace,monospace; color:var(--amber); }
  .bar { height:10px; border-radius:5px; display:flex; overflow:hidden; background:#0c0d11; }
  .bar>span { display:block; height:100%; }
  .legend { display:flex; gap:14px; flex-wrap:wrap; font-size:11px; color:var(--dim); margin-top:8px; }
  .legend i { width:9px; height:9px; border-radius:2px; display:inline-block; margin-right:4px; vertical-align:middle; }
  button { background:var(--amber); color:#1a1505; border:0; border-radius:7px; padding:8px 14px;
    font-weight:700; cursor:pointer; font-size:13px; }
  button.ghost { background:transparent; color:var(--ink); border:1px solid var(--line); font-weight:600; }
  button:hover { filter:brightness(1.05); }
  .row { display:flex; gap:10px; align-items:center; }
  pre.export { background:#0c0d11; border:1px solid var(--line); border-radius:8px; padding:12px;
    font-size:11px; max-height:240px; overflow:auto; color:var(--dim); white-space:pre; }
  .hint { font-size:11px; color:var(--dim); }
</style>
</head>
<body>
<div id="tooltip"></div>
<header>
  <h1><span class="tag">xPunks</span> participation rubric tuner</h1>
  <div class="meta" id="meta"></div>
</header>
<div class="layout">
  <aside>
    <div class="row" style="margin-bottom:12px; justify-content:space-between;">
      <h2 style="margin:0;">Knobs</h2>
      <button class="ghost" id="reset" style="padding:4px 9px; font-size:11px;">Reset</button>
    </div>
    <div class="cat">
      <div class="hd"><span class="dot" style="background:var(--amber)"></span>Eligibility</div>
      <div class="rule">
        <div class="rn">Who qualifies</div>
        <div class="rd">filters applied before scoring</div>
        <div class="knobs">
          <div class="knob"><label>min_points
            <span class="tip" data-tip="Minimum TOTAL points (after the multiplier) a wallet must reach to receive any reward. Below this → nothing. A points threshold, not ETH.">?</span></label>
            <input type="number" id="minpts" step="1" min="0"></div>
          <div class="knob"><label>min_history_days
            <span class="tip" data-tip="Drop wallets whose ENTIRE token history (first acquisition to last activity) spans fewer than this many days — the just-in-time / quick-flip filter. 0 = off. ~1036 wallets have a sub-2-day history.">?</span></label>
            <input type="number" id="minhist" step="1" min="0"></div>
        </div>
      </div>
    </div>
    <div id="alloc"></div>
    <div id="mults"></div>
    <div id="rules"></div>
  </aside>
  <main>
    <div class="cards" id="cards"></div>
    <div class="grid2">
      <div class="panel">
        <h2>Reward per wallet — distribution</h2>
        <canvas id="hist" height="200"></canvas>
        <div class="hint" id="histhint"></div>
      </div>
      <div class="panel">
        <h2>Where the pool flows (by category)</h2>
        <div class="bar" id="catbar" style="height:16px; margin:6px 0 4px;"></div>
        <div class="legend" id="catlegend"></div>
        <h2 style="margin-top:16px;">Concentration</h2>
        <canvas id="lorenz" height="150"></canvas>
        <div class="hint" id="ginihint"></div>
      </div>
    </div>
    <div class="panel" style="margin-bottom:16px;">
      <h2>Top 20 wallets</h2>
      <table id="top"><thead></thead><tbody></tbody></table>
    </div>
    <div class="panel">
      <div class="row" style="justify-content:space-between; margin-bottom:10px;">
        <h2 style="margin:0;">Export tuned rubric</h2>
        <div class="row">
          <button id="copy" class="ghost">Copy JSON</button>
          <button id="download">Download rubric.json</button>
        </div>
      </div>
      <div class="hint" style="margin-bottom:8px;">Drop the downloaded file into
        <span class="mono">.context/data/rewards/config/rubric.json</span>, then re-run
        <span class="mono">score.py</span> + <span class="mono">allocate.py</span>.</div>
      <pre class="export" id="exportjson"></pre>
    </div>
  </main>
</div>
<script>
const DATA = /*__DATA__*/null;
const CATCOLORS = {governance:'var(--gov)', holding:'var(--hold)', loyalty:'var(--loya)',
  minting:'var(--mint)', other:'var(--other)'};
const RAWCOLORS = {governance:'#e0529c', holding:'#4f9ad8', loyalty:'#9b6dd6', minting:'#3fc78a', other:'#777'};
const OPS = {'>':(a,b)=>a>b,'>=':(a,b)=>a>=b,'<':(a,b)=>a<b,'<=':(a,b)=>a<=b,'==':(a,b)=>a===b};

const fieldIdx = {}; DATA.fields.forEach((f,i)=>fieldIdx[f]=i+1); // +1: col0 is address
const excluded = new Set(DATA.exclusions);
let rubric = JSON.parse(JSON.stringify(DATA.rubric));
const DEFAULT = JSON.parse(JSON.stringify(DATA.rubric));

function ruleField(row, rule){ return rule.field ? row[fieldIdx[rule.field]] : 0; }
function evalRule(row, rule){
  const v = ruleField(row, rule) || 0;
  if (rule.type==='flat'){
    const op = rule.op || 'truthy';
    const cond = op==='truthy' ? v!==0 : OPS[op](v, rule.value);
    return cond ? +rule.points : 0;
  }
  if (rule.type==='per_unit'){ let p=v*rule.points_per; return rule.cap!=null?Math.min(p,rule.cap):p; }
  if (rule.type==='scaled'){ return v*rule.points_per; }
  return 0;
}
function evalMultipliers(row){
  let factor=1;
  for (const m of (rubric.multipliers||[])){
    if (m.when.every(c=>OPS[c.op]((row[fieldIdx[c.field]]||0), c.value))) factor*=m.factor;
  }
  return factor;
}
function scoreAll(){
  const minp=rubric.eligibility.min_points;
  const minHist=rubric.eligibility.min_history_days||0;
  const hIdx=fieldIdx['historySpanDays'];
  const out=[]; const catTot={}; let sumBase=0; let jit=0;
  for (const row of DATA.rows){
    if (excluded.has(row[0])) continue;
    if (minHist>0 && (row[hIdx]||0)<minHist){ jit++; continue; }
    let base=0; const cats={};
    for (const rule of rubric.rules){
      const p=evalRule(row,rule); base+=p;
      cats[rule.category]=(cats[rule.category]||0)+p;
    }
    const factor=evalMultipliers(row);
    const total=base*factor;
    if (total < minp) continue;
    out.push({addr:row[0], pts:total, base, factor, cats, row});
    sumBase+=base;
    for (const k in cats) catTot[k]=(catTot[k]||0)+cats[k];
  }
  out.sort((a,b)=>b.pts-a.pts);
  return {out, catTot, sumBase, jit};
}
function shape(p){ const a=rubric.allocation||{transform:'linear'};
  if (p<=0) return 0;
  if (a.transform==='sqrt') return Math.sqrt(p);
  if (a.transform==='power') return Math.pow(p, a.power);
  return p; }
function allocateEth(out){
  const pool=DATA.poolEth; const floor=(rubric.allocation&&rubric.allocation.min_payout_eth)||0;
  out.forEach(o=>o.eth=0); let active=out.slice();
  while(true){
    const w=active.map(o=>shape(o.pts)); const tot=w.reduce((a,b)=>a+b,0)||1;
    active.forEach((o,i)=>o.eth=pool*w[i]/tot);
    if (floor<=0) break;
    const below=active.filter(o=>o.eth<floor);
    if (!below.length || below.length>=active.length) break;
    const bs=new Set(below.map(o=>o.addr)); below.forEach(o=>o.eth=0);
    active=active.filter(o=>!bs.has(o.addr));
  }
  return active.length;
}
function nakamoto(sortedEths, pool){ let cum=0,c=0; for(const v of sortedEths){cum+=v;c++; if(cum>pool/2)break;} return c; }

function median(a){ if(!a.length) return 0; const s=[...a].sort((x,y)=>x-y); const m=s.length>>1;
  return s.length%2?s[m]:(s[m-1]+s[m])/2; }
function gini(vals){ if(vals.length<2) return 0; const s=[...vals].sort((a,b)=>a-b);
  let cum=0,wsum=0; const n=s.length; const tot=s.reduce((a,b)=>a+b,0)||1;
  for(let i=0;i<n;i++){ cum+=s[i]; wsum+=cum; } return (n+1-2*wsum/tot)/n; }
function fmtEth(e){ return e>=0.01?e.toFixed(4):e.toExponential(2); }
function usd(e){ return '$'+(e*1623).toLocaleString(undefined,{maximumFractionDigits:0}); }

function render(){
  const {out, catTot, sumBase, jit} = scoreAll();
  allocateEth(out);
  const pool = DATA.poolEth;
  const recips = out.filter(o=>o.eth>0);
  const eths = recips.map(o=>o.eth).sort((a,b)=>b-a);
  const avg = recips.length?pool/recips.length:0;
  const med = median(eths);
  const voters = recips.filter(o=>(o.cats.governance||0)>0);
  const voterEth = voters.reduce((a,o)=>a+o.eth,0);
  const g = gini(eths);
  const top10 = eths.slice(0,10).reduce((a,b)=>a+b,0);
  const nak = nakamoto(eths, pool);
  const ratio = med>0 ? eths[0]/med : 0;
  const nMult = recips.filter(o=>o.factor!==1).length;

  const cards=[
    ['Recipients', recips.length.toLocaleString(), jit?`${jit.toLocaleString()} JIT dropped`:'wallets paid'],
    ['Average / wallet', fmtEth(avg)+' ETH', usd(avg)],
    ['Median / wallet', fmtEth(med)+' ETH', usd(med)],
    ['Top / median', ratio.toFixed(1)+'x', ratio<=15?'healthy spread':'concentrated'],
    ['Top 10 share', (100*top10/pool).toFixed(1)+'%', 'of the pool'],
    ['Nakamoto', nak.toLocaleString(), 'wallets to reach 50%'],
    ['Gini', g.toFixed(3), g<0.4?'fairly flat':g<0.6?'moderate':'concentrated'],
    ['Intersection bonus', nMult.toLocaleString(), 'holder+voter wallets'],
    ['Voters reached', voters.length.toLocaleString(), (100*voterEth/pool).toFixed(1)+'% of ETH'],
  ];
  document.getElementById('cards').innerHTML = cards.map(c=>
    `<div class="card"><div class="k">${c[0]}</div><div class="v">${c[1]}</div><div class="s">${c[2]}</div></div>`).join('');

  drawHist(eths, pool);
  const cats=Object.keys(catTot).sort((a,b)=>catTot[b]-catTot[a]);
  document.getElementById('catbar').innerHTML = cats.map(k=>
    `<span style="width:${100*catTot[k]/(sumBase||1)}%;background:${RAWCOLORS[k]||'#777'}"></span>`).join('');
  document.getElementById('catlegend').innerHTML = cats.map(k=>
    `<span><i style="background:${RAWCOLORS[k]||'#777'}"></i>${k} ${(100*catTot[k]/(sumBase||1)).toFixed(1)}%</span>`).join('')
    + `<span style="color:var(--dim)">(base points, pre-multiplier)</span>`;
  drawLorenz(eths);
  document.getElementById('ginihint').textContent =
    `Gini ${g.toFixed(3)} — 0 = equal, 1 = one wallet takes all. Nakamoto ${nak} (wallets to reach 50% of pool). `
    + `Top 10 wallets = ${(100*top10/pool).toFixed(1)}% of the pool.`;

  // top table (by ETH)
  document.querySelector('#top thead').innerHTML =
    '<tr><th>wallet</th><th>points</th><th>×</th><th>ETH</th><th>USD</th><th>gov</th><th>hold</th><th>loya</th><th>mint</th>'
    +'<th>held</th><th>minted</th><th>voted</th></tr>';
  const tops = recips.slice().sort((a,b)=>b.eth-a.eth).slice(0,20);
  document.querySelector('#top tbody').innerHTML = tops.map(o=>{
    const c=o.cats; const r=o.row;
    return `<tr><td class="addr">${o.addr.slice(0,8)}…${o.addr.slice(-4)}</td>`
      +`<td>${o.pts.toFixed(0)}</td><td>${o.factor!==1?o.factor+'x':''}</td>`
      +`<td>${fmtEth(o.eth)}</td><td>${usd(o.eth)}</td>`
      +`<td>${(c.governance||0).toFixed(0)}</td><td>${(c.holding||0).toFixed(0)}</td>`
      +`<td>${(c.loyalty||0).toFixed(0)}</td><td>${(c.minting||0).toFixed(0)}</td>`
      +`<td>${r[fieldIdx.currentHoldings]||0}</td><td>${r[fieldIdx.mintedCount]||0}</td>`
      +`<td>${r[fieldIdx.proposalsVoted]||0}</td></tr>`;
  }).join('');

  document.getElementById('exportjson').textContent = JSON.stringify(rubric, null, 2);
}

function drawHist(eths, pool){
  const cv=document.getElementById('hist'); const ctx=setup(cv);
  const W=cv.width, H=cv.height, pad=26;
  // log bins from min positive to max
  const pos=eths.filter(e=>e>0); if(!pos.length){ctx.fillStyle='#888';ctx.fillText('no recipients',10,20);return;}
  const lo=Math.log10(Math.max(1e-6,Math.min(...pos))), hi=Math.log10(Math.max(...pos));
  const N=28, bins=new Array(N).fill(0);
  for(const e of pos){ let t=(Math.log10(e)-lo)/(hi-lo||1); let i=Math.min(N-1,Math.max(0,Math.floor(t*N))); bins[i]++; }
  const max=Math.max(...bins);
  const bw=(W-pad*2)/N;
  ctx.fillStyle='#ffbf00';
  bins.forEach((c,i)=>{ const h=(H-pad*1.5)*c/max; ctx.fillRect(pad+i*bw+1, H-pad-h, bw-2, h); });
  ctx.fillStyle='#9aa0b0'; ctx.font='10px monospace';
  ctx.fillText(fmtEth(Math.pow(10,lo))+' ETH', pad, H-8);
  ctx.fillText(fmtEth(Math.pow(10,hi)), W-pad-70, H-8);
  document.getElementById('histhint').textContent =
    `${pos.length} wallets, log-scaled buckets. Tall left bars = many tiny (dust) rewards.`;
}
function drawLorenz(eths){
  const cv=document.getElementById('lorenz'); const ctx=setup(cv);
  const W=cv.width,H=cv.height,pad=20; const s=[...eths].sort((a,b)=>a-b);
  const tot=s.reduce((a,b)=>a+b,0)||1; let cum=0;
  ctx.strokeStyle='#2b2f3d'; ctx.beginPath(); ctx.moveTo(pad,H-pad); ctx.lineTo(W-pad,pad); ctx.stroke();
  ctx.strokeStyle='#4f9ad8'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(pad,H-pad);
  s.forEach((v,i)=>{ cum+=v; const x=pad+(W-2*pad)*(i+1)/s.length; const y=(H-pad)-(H-2*pad)*cum/tot; ctx.lineTo(x,y); });
  ctx.stroke();
}
function setup(cv){ const r=window.devicePixelRatio||1; const w=cv.clientWidth;
  cv.width=w*r; cv.height=cv.height*1; const ctx=cv.getContext('2d'); ctx.setTransform(r,0,0,1,0,0);
  cv.width=w*r; ctx.scale(r,1); ctx.clearRect(0,0,w,cv.height); return ctx; }

// ---- knob tooltips ----
function knobTip(r, prop){
  const f = r.field || '';
  const cond = r.op==='truthy' ? `${f} is non-zero` : `${f} ${r.op} ${r.value}`;
  if (prop==='points')
    return `Flat bonus: +${r.points} points awarded ONCE if ${cond}. Not per unit — you either get it or you don't.`;
  if (prop==='value')
    return `Threshold on the metric ${f} (e.g. days held, count). The bonus applies when ${f} ${r.op} this number. This is a METRIC value, NOT points.`;
  if (prop==='points_per' && r.type==='per_unit')
    return `Points per unit: +${r.points_per} points for each 1 of ${f} (e.g. per token-day, per proposal voted). Accumulates up to the cap.`;
  if (prop==='points_per' && r.type==='scaled')
    return `Max points for this rule. ${f} runs 0..1, and the wallet gets points_per × ${f}. So ${r.points_per} is the most it can give (at ${f}=1); half that at ${f}=0.5.`;
  if (prop==='cap'){
    const units = r.points_per ? Math.round(r.cap/r.points_per) : '?';
    return `Cap = the MAXIMUM POINTS this rule can contribute — a ceiling on (points_per × ${f}), NOT a limit on entries. With +${r.points_per}/unit and cap ${r.cap}, it maxes out at ${units} units; more than that adds nothing.`;
  }
  return '';
}

// ---- controls ----
function buildAlloc(){
  const a = rubric.allocation || (rubric.allocation={transform:'linear',power:0.5,min_payout_eth:0});
  const host=document.getElementById('alloc'); host.className='cat'; host.innerHTML=
    `<div class="hd"><span class="dot" style="background:var(--amber)"></span>Allocation shape</div>
     <div class="rule"><div class="rn">How points become ETH</div>
       <div class="rd">flatten the tail and prune dust (research: top ~5-15x median, not 100x)</div>
       <div class="knobs">
         <div class="knob"><label>transform
           <span class="tip" data-tip="How summed points map to ETH. linear = straight proportional. sqrt / power flatten the heavy tail so the most-engaged wallet gets a few-x the median instead of 100x. Our points are already capped, so this is fine-tuning.">?</span></label>
           <select id="tf" style="width:90px;background:#0c0d11;border:1px solid var(--line);color:var(--ink);border-radius:5px;padding:4px;font-size:12px;">
             <option value="linear">linear</option><option value="sqrt">sqrt</option><option value="power">power</option></select></div>
         <div class="knob"><label>power
           <span class="tip" data-tip="Only used when transform = power. Each wallet's points are raised to this exponent before the split. <1 flattens (0.5 = sqrt, 0.35 = stronger). =1 is linear.">?</span></label>
           <input type="number" id="pw" step="0.05" value="${a.power}"></div>
         <div class="knob"><label>min_payout_eth
           <span class="tip" data-tip="Minimum ETH a wallet may receive. Wallets that would get less are pruned and their share is redistributed to everyone above the floor (iterated). The main dust lever: a ~0.002 ETH floor cuts recipients ~6093→3400 and lifts the median. 0 = off.">?</span></label>
           <input type="number" id="floor" step="0.0005" value="${a.min_payout_eth}"></div>
       </div></div>`;
  document.getElementById('tf').value=a.transform;
  document.getElementById('tf').onchange=e=>{ a.transform=e.target.value; render(); };
  document.getElementById('pw').oninput=e=>{ a.power=+e.target.value||0; render(); };
  document.getElementById('floor').oninput=e=>{ a.min_payout_eth=+e.target.value||0; render(); };
}
function buildMults(){
  const host=document.getElementById('mults'); const ms=rubric.multipliers||[];
  if(!ms.length){ host.innerHTML=''; return; }
  host.className='cat'; host.innerHTML=
    `<div class="hd"><span class="dot" style="background:#d98f4f"></span>Multipliers</div>`
    + ms.map((m,i)=>`<div class="rule"><div class="rn">${m.id}</div>
        <div class="rd">${(m._doc||'').replace(/</g,'&lt;')}</div>
        <div class="knobs"><div class="knob"><label>factor
          <span class="tip" data-tip="Multiplies a wallet's TOTAL points by this if it meets ALL the conditions (${m.when.map(c=>c.field+' '+c.op+' '+c.value).join(' AND ')}). 1.0 = off. Applies on top of all rule points.">?</span></label>
          <input type="number" step="0.05" data-mi="${i}" value="${m.factor}"></div></div></div>`).join('');
  host.querySelectorAll('input').forEach(inp=>{
    inp.oninput=e=>{ rubric.multipliers[+e.target.dataset.mi].factor=+e.target.value||1; render(); };
  });
}
function buildControls(){
  document.getElementById('minpts').value = rubric.eligibility.min_points;
  document.getElementById('minpts').oninput = e=>{ rubric.eligibility.min_points=+e.target.value||0; render(); };
  document.getElementById('minhist').value = rubric.eligibility.min_history_days||0;
  document.getElementById('minhist').oninput = e=>{ rubric.eligibility.min_history_days=+e.target.value||0; render(); };
  buildAlloc();
  buildMults();
  const cats={}; rubric.rules.forEach((r,i)=>{ (cats[r.category]=cats[r.category]||[]).push(i); });
  const host=document.getElementById('rules'); host.innerHTML='';
  for (const cat in cats){
    const box=document.createElement('div'); box.className='cat';
    box.innerHTML=`<div class="hd"><span class="dot" style="background:${RAWCOLORS[cat]||'#777'}"></span>${cat}</div>`;
    for (const i of cats[cat]){
      const r=rubric.rules[i];
      const knobs=[];
      if (r.type==='flat'){ knobs.push(['points',i,'points']);
        if (r.op && r.op!=='truthy') knobs.push(['value',i,'value']); }
      if (r.type==='per_unit'){ knobs.push(['points_per',i,'points_per']);
        if (r.cap!=null) knobs.push(['cap',i,'cap']); }
      if (r.type==='scaled'){ knobs.push(['points_per',i,'points_per']); }
      const div=document.createElement('div'); div.className='rule';
      div.innerHTML=`<div class="rn">${r.id}</div><div class="rd">${(r._doc||'').replace(/</g,'&lt;')}</div>`
        +`<div class="knobs">`+knobs.map(k=>{
          const tip=knobTip(r,k[2]).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
          return `<div class="knob"><label>${k[0]} <span class="tip" data-tip="${tip}">?</span></label>`
            +`<input type="number" step="any" data-i="${k[1]}" data-p="${k[2]}" value="${r[k[2]]}"></div>`;
        }).join('')+`</div>`;
      box.appendChild(div);
    }
    host.appendChild(box);
  }
  host.querySelectorAll('input').forEach(inp=>{
    inp.oninput=e=>{ const i=+e.target.dataset.i, p=e.target.dataset.p; rubric.rules[i][p]=+e.target.value; render(); };
  });
}

document.getElementById('reset').onclick=()=>{ rubric=JSON.parse(JSON.stringify(DEFAULT)); buildControls(); render(); };
document.getElementById('download').onclick=()=>{
  const blob=new Blob([JSON.stringify(rubric,null,2)],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='rubric.json'; a.click();
};
document.getElementById('copy').onclick=()=>navigator.clipboard.writeText(JSON.stringify(rubric,null,2));

// floating tooltip (appended to body so it's never clipped by the scrolling sidebar)
const tooltip=document.getElementById('tooltip');
document.addEventListener('mouseover', e=>{
  const t=e.target.closest('.tip'); if(!t) return;
  tooltip.textContent=t.dataset.tip; tooltip.style.display='block';
  const r=t.getBoundingClientRect();
  tooltip.style.left=Math.max(8, Math.min(window.innerWidth-276, r.left-10))+'px';
  tooltip.style.top=(r.bottom+7)+'px';
});
document.addEventListener('mouseout', e=>{ if(e.target.closest('.tip')) tooltip.style.display='none'; });

document.getElementById('meta').textContent =
  `${DATA.rows.length.toLocaleString()} wallets · pool ${DATA.poolEth.toFixed(4)} ETH · snapshot block ${DATA.snapshotBlock} · rubric ${rubric.version}`;
buildControls();
render();
window.addEventListener('resize', render);
</script>
</body>
</html>
"""


if __name__ == "__main__":
    config.ensure_dirs()
    build()
