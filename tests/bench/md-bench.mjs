// Multi-Delivery M0 benchmark. Synthetic data only, fixed seeds, no network.
// Usage: node --no-warnings tests/bench/md-bench.mjs [--n 1000] [--json out.json] [--sample sample.json]
//
// All distances are STRAIGHT-LINE km unless a field is explicitly named *Road*. Deadline feasibility is an
// ESTIMATE from assumed speed/service time; the Monte Carlo section shows how often the estimate would hold
// under randomised real-world conditions. None of these numbers is a delivery guarantee.
import { writeFileSync, readFileSync } from 'node:fs';
import { DEFAULTS, stopsOf, evaluate, exactRoute, nearestNeighborRoute, insertionRoute, insertOrder,
  sequentialBaseline, capacityState } from '../../public/route-plan.js';
import { distanceKm, encode, decodeBounds } from '../../public/geo.js';

const arg = (k, def) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : def; };
const N = +arg('--n', 1000), JSON_OUT = arg('--json', null), SAMPLE_OUT = arg('--sample', null);
const O = { ...DEFAULTS, bufferMin: 0 }; // variants set their own planning buffer (O_PLAN)

// ---------- seeded synthetic world ----------
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const AREAS = {
  dense:  { center: { lat: 32.075, lng: 34.781 }, restKm: 3,  drop: [1, 6] },   // Tel Aviv-like
  medium: { center: { lat: 32.800, lng: 34.990 }, restKm: 4,  drop: [1, 8] },   // Haifa-like
  rural:  { center: { lat: 32.920, lng: 35.300 }, restKm: 12, drop: [2, 15] },  // Galilee-like
};
const move = (p, km, deg) => { const b = deg * Math.PI / 180; return { lat: p.lat + km * Math.cos(b) / 111.2, lng: p.lng + km * Math.sin(b) / (111.2 * Math.cos(p.lat * Math.PI / 180)) }; };
const fairPrice = km => Math.max(20, Math.round((15 + 3.5 * Math.min(km, 10) + 2 * Math.max(0, km - 10)) / 5) * 5); // same formula as index.html
const roadKmField = (a, b) => Math.max(1, Math.round(distanceKm(a, b) * 1.3));                                   // same as index.html roadKm()

// On-road synthetic points and measured road factors / free-flow speeds (built once with a LOCAL OSRM: md-make-points.mjs)
const POOL = JSON.parse(readFileSync(new URL('../fixtures/md-points.json', import.meta.url), 'utf8')).areas;
const P = a => ({ lat: a[0], lng: a[1] });
function pickNear(R, area, center, maxKm, minKm = 0) {
  const pts = POOL[area].points;
  for (let i = 0; i < 400; i++) { const p = P(pts[Math.floor(R() * pts.length)]); const dk = distanceKm(center, p); if (dk <= maxKm && dk >= minKm) return p; }
  return null;
}
function makeScenario(id, area, R, now) {
  const A = AREAS[area];
  const rests = []; while (rests.length < 6) { const p = pickNear(R, area, A.center, A.restKm); if (p) rests.push(p); }
  const mk = (oid, status) => {
    let pickup = null, drop = null;
    while (!drop) { pickup = pickNear(R, area, rests[Math.floor(R() * rests.length)], 0.3) || rests[0]; drop = pickNear(R, area, pickup, A.drop[1], A.drop[0]); }
    const km = roadKmField(pickup, drop);
    return { id: oid, status, pickup, drop, km, readyAt: now + Math.round((status === 'open' ? R() * 40 : -R() * 10)) * 60000, price: fairPrice(km), solo: status === 'open' && R() < 0.1 };
  };
  const nAct = [0, 0, 1, 1, 2][Math.floor(R() * 5)];
  const active = Array.from({ length: nAct }, (_, i) => mk('a' + i, R() < 0.5 ? 'taken' : 'picked'));
  const open = Array.from({ length: 5 + Math.floor(R() * 11) }, (_, i) => mk('o' + i, 'open'));
  const pos = pickNear(R, area, active[0] ? active[0].pickup : rests[0], 1.5) || rests[0];
  return { id, area, now, pos, active, open };
}

// ---------- information scenarios (what the planner may know about a candidate's drop-off) ----------
const cellCenter = p => { const b = decodeBounds(encode(p, 5)); return { lat: (b.latLo + b.latHi) / 2, lng: (b.lngLo + b.lngHi) / 2 }; };
const INFO = {
  none:  o => ({ ...o, drop: null }),             // today's public data: pickup (rounded) + km only
  area:  o => ({ ...o, drop: cellCenter(o.drop) }),// geohash-5 cell (~4.9 x 4.9 km) centre
  exact: o => ({ ...o }),                          // reference only: exact drop-off
};
const roundPickup = o => ({ ...o, pickup: { lat: Math.round(o.pickup.lat * 100) / 100, lng: Math.round(o.pickup.lng * 100) / 100 } }); // public pickup is rounded to 0.01°

// ---------- complete approaches: selection + routing ----------
// Each returns { ids, seqIds:[{id,kind}] } using ONLY planning information; evaluation uses true data afterwards.
const routeIds = r => r.seq.map(s => ({ id: s.id, kind: s.kind }));
function eligible(sc, cands) {
  const anchors = [sc.pos, ...sc.active.flatMap(a => stopsOf(a, O).map(s => s.at))];
  return cands.filter(c => !c.solo && Math.min(...anchors.map(a => distanceKm(a, c.pickup))) <= O.candidateRadiusKm);
}
let O_PLAN = O;
const APPROACHES = {
  // Nearest Neighbour: take the nearest pickups (up to free capacity), route by nearest neighbour.
  nn(sc, cands, free) {
    const pool = eligible(sc, cands).sort((a, b) => distanceKm(sc.pos, a.pickup) - distanceKm(sc.pos, b.pickup));
    let best = null;
    for (let k = 1; k <= free; k++) {
      const set = pool.slice(0, k); if (set.length < k) break;
      const r = nearestNeighborRoute(sc.pos, sc.now, [...sc.active, ...set].flatMap(x => stopsOf(x, O_PLAN)), O_PLAN);
      if (!r.feasible) continue;
      const base = sequentialBaseline(sc.pos, sc.now, sc.active, set, O_PLAN), gain = base.km - r.km;
      if (!best || gain > best.gain) best = { ids: set.map(x => x.id), seq: routeIds(r), gain };
    }
    return best;
  },
  // Greedy: repeatedly add the candidate with the cheapest feasible insertion (one pass, no combinations).
  greedy(sc, cands, free) {
    let cur = exactRoute(sc.pos, sc.now, sc.active.flatMap(a => stopsOf(a, O_PLAN)), O_PLAN), chosen = [], best = null;
    const pool = eligible(sc, cands);
    for (let k = 1; k <= free; k++) {
      let pick = null;
      for (const c of pool) { if (chosen.includes(c)) continue; const ins = insertOrder(sc.pos, sc.now, cur.seq, stopsOf(c, O_PLAN), O_PLAN); if (ins.feasible && (!pick || ins.km < pick.r.km)) pick = { c, r: ins }; }
      if (!pick) break;
      chosen = [...chosen, pick.c]; cur = pick.r;
      const base = sequentialBaseline(sc.pos, sc.now, sc.active, chosen, O_PLAN), gain = base.km - cur.km;
      if (!best || gain > best.gain) best = { ids: chosen.map(x => x.id), seq: routeIds(cur), gain };
    }
    return best;
  },
  // Exact: greedy screen to top-K, then every combination routed by exact pickup-and-delivery enumeration.
  exact(sc, cands, free) {
    const base0 = exactRoute(sc.pos, sc.now, sc.active.flatMap(a => stopsOf(a, O_PLAN)), O_PLAN);
    const top = eligible(sc, cands).map(c => ({ c, ins: insertOrder(sc.pos, sc.now, base0.seq, stopsOf(c, O_PLAN), O_PLAN) }))
      .filter(x => x.ins.feasible).sort((a, b) => a.ins.km - b.ins.km).slice(0, O_PLAN.topK).map(x => x.c);
    let best = null;
    const rec = (from, set) => {
      if (set.length) {
        const r = exactRoute(sc.pos, sc.now, [...sc.active, ...set].flatMap(x => stopsOf(x, O_PLAN)), O_PLAN, true);
        if (r.feasible) { const base = sequentialBaseline(sc.pos, sc.now, sc.active, set, O_PLAN), gain = base.km - r.km; if (!best || gain > best.gain) best = { ids: set.map(x => x.id), seq: routeIds(r), gain }; }
      }
      if (set.length === free) return;
      for (let i = from; i < top.length; i++) rec(i + 1, [...set, top[i]]);
    };
    rec(0, []);
    return best;
  },
};

// ---------- evaluation with TRUE coordinates ----------
const OT = { ...DEFAULTS, bufferMin: 0 }; // true window for evaluation (no planning buffer)
function trueStops(sc, seqIds) {
  const byId = new Map([...sc.active, ...sc.open].map(o => [o.id, o]));
  const out = [];
  for (const s of seqIds) {
    const st = stopsOf(byId.get(s.id), OT); // true order: P,D or D
    if (s.kind === 'L') out.push(...st); else out.push(st.find(x => x.kind === s.kind));
  }
  return out;
}
function monteCarloMet(sc, stops, R, runs = 200) {
  const F = POOL[sc.area].roadFactors, V = POOL[sc.area].freeFlowKmh;
  let met = 0;
  for (let r = 0; r < runs; r++) {
    let pos = sc.pos, t = sc.now, ok = true;
    for (const s of stops) {
      const km = distanceKm(pos, s.at) * F[Math.floor(R() * F.length)];   // measured road/straight factor (local OSRM)
      const kmh = V[Math.floor(R() * V.length)] / (1.0 + R() * 0.8);      // measured free-flow speed / ASSUMED traffic 1.0-1.8
      t += km / kmh * 3600000;
      if (s.kind === 'P') t = Math.max(t, s.ready);
      t += (2 + R() * 6) * 60000;                                         // ASSUMED 2-8 min per stop
      if (s.kind === 'D' && t > s.due) ok = false;
      pos = s.at;
    }
    if (ok) met++;
  }
  return met / runs;
}

const q = (arr, p) => { if (!arr.length) return null; const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]; };
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
function bootCI(arr, R, B = 1000) { if (arr.length < 2) return [null, null]; const m = []; for (let b = 0; b < B; b++) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[Math.floor(R() * arr.length)]; m.push(s / arr.length); } return [q(m, 0.025), q(m, 0.975)]; }

// ---------- single-courier experiment ----------
const R = rng(20261214), MC = rng(99), BOOT = rng(7);
const now = Date.UTC(2026, 11, 14, 10, 0);
const scenarios = []; const areas = Object.keys(AREAS);
for (let i = 0; i < N; i++) scenarios.push(makeScenario('s' + i, areas[i % 3], R, now));

const results = {}; const sample = [];
const VARIANTS = [];
for (const info of Object.keys(INFO)) for (const ap of Object.keys(APPROACHES)) VARIANTS.push({ info, ap, buf: 0 });
for (const info of ['area', 'exact']) for (const buf of [10, 15]) VARIANTS.push({ info, ap: 'exact', buf });
for (const { info, ap, buf } of VARIANTS) {
  O_PLAN = { ...O, bufferMin: buf };
  const key = `${info}/${ap}${buf ? '+buf' + buf : ''}`; const rows = [];
  for (const sc of scenarios) {
    const cap = capacityState(sc.active, O); if (!cap.canAdd) { rows.push({ area: sc.area, offered: false, capFull: true }); continue; }
    const cands = sc.open.map(roundPickup).map(INFO[info]);
    const t0 = performance.now(); const pick = APPROACHES[ap](sc, cands, cap.free); const ms = performance.now() - t0;
    if (!pick || pick.gain <= 0.05) { rows.push({ area: sc.area, offered: false, ms }); continue; }
    const chosen = pick.ids.map(id => sc.open.find(o => o.id === id));
    const ts = trueStops(sc, pick.seq);
    const batched = evaluate(sc.pos, sc.now, ts, OT);
    const base = sequentialBaseline(sc.pos, sc.now, sc.active, chosen, OT);
    const row = { area: sc.area, offered: true, ms, size: chosen.length, plannedGain: pick.gain,
      kmBatched: batched.km, kmBase: base.km, saveKm: base.km - batched.km, savePct: (base.km - batched.km) / base.km * 100,
      estFeasibleTrue: batched.feasible, mcMet: monteCarloMet(sc, ts, MC, 100), mcMetBase: monteCarloMet(sc, base.seq, MC, 100), revenue: chosen.reduce((s, o) => s + o.price, 0) };
    rows.push(row);
    if (info === 'exact' && ap === 'exact' && SAMPLE_OUT && sample.length < 150 && sample.filter(x => x.area === sc.area).length < 50)
      sample.push({ id: sc.id, area: sc.area, start: sc.pos, batched: ts.map(s => s.at), base: base.seq.map(s => s.at) });
  }
  results[key] = rows;
}

function summarize(rows, R2) {
  const off = rows.filter(r => r.offered), eligibleRows = rows.filter(r => !r.capFull);
  const save = off.map(r => r.savePct), saveKm = off.map(r => r.saveKm);
  return {
    scenarios: rows.length, eligible: eligibleRows.length, offered: off.length, offerRate: off.length / Math.max(1, eligibleRows.length) * 100,
    meanSavePct: mean(save), ci95MeanSavePct: bootCI(save, R2), p10: q(save, .1), median: q(save, .5), p90: q(save, .9),
    meanSaveKm: mean(saveKm), negativeTrue: off.filter(r => r.saveKm < 0).length,
    estFeasibleOnTrueData: off.filter(r => r.estFeasibleTrue).length, mcMetMean: mean(off.map(r => r.mcMet)) * 100, mcMetBaseMean: mean(off.map(r => r.mcMetBase)) * 100,
    meanSize: mean(off.map(r => r.size)),
    msMedian: q(rows.map(r => r.ms).filter(x => x != null), .5), msP95: q(rows.map(r => r.ms).filter(x => x != null), .95), msMax: Math.max(...rows.map(r => r.ms ?? 0)),
    revPerKmBatched: mean(off.map(r => r.revenue / (r.kmBatched))), revPerKmBase: mean(off.map(r => r.revenue / (r.kmBase))),
  };
}
const f = (x, d = 1) => x == null || Number.isNaN(x) ? '—' : x.toFixed(d);
const summary = {};
console.log(`Multi-Delivery M0 benchmark — ${N} synthetic single-courier scenarios (dense/medium/rural), seed 20261214`);
console.log(`Planning assumptions: window ${O.windowMin} min after ready time (experimental), ${O.speedKmh} km/h on road km, road factor ${O.roadFactor}, ${O.serviceMin} min/stop; max ${O.maxOrders} orders. Points: synthetic on-road (local OSRM).`);
console.log('Monte Carlo ("MC met"): measured road factors and free-flow speeds per area, ASSUMED traffic slowdown x1.0-1.8 and 2-8 min per stop.');
console.log('Savings = straight-line km of the single-delivery workflow vs the planned batch, both measured on TRUE coordinates.\n');
for (const scope of ['all', ...areas]) {
  console.log(`[${scope}]`);
  console.log('info/approach       offered  mean save% [95% CI]      p10/median/p90   mean km  worse  estOK(true)  MC met batch/single  size  ms med/p95/max     ₪/km batch vs single');
  for (const key of Object.keys(results)) {
    const rows = scope === 'all' ? results[key] : results[key].filter(r => r.area === scope);
    const s = summarize(rows, BOOT); summary[scope + ':' + key] = s;
    console.log(`${key.padEnd(19)} ${f(s.offerRate).padStart(5)}%  ${f(s.meanSavePct).padStart(5)} [${f(s.ci95MeanSavePct[0])}–${f(s.ci95MeanSavePct[1])}]`.padEnd(48) +
      `${f(s.p10)}/${f(s.median)}/${f(s.p90)}`.padEnd(17) + `${f(s.meanSaveKm, 2)}`.padStart(7) + `${String(s.negativeTrue).padStart(7)}` +
      `   ${s.estFeasibleOnTrueData}/${s.offered}`.padEnd(13) + `${f(s.mcMetMean)}% / ${f(s.mcMetBaseMean)}%`.padStart(18) + `${f(s.meanSize, 2)}`.padStart(6) +
      `   ${f(s.msMedian, 2)}/${f(s.msP95, 2)}/${f(s.msMax, 1)}`.padEnd(18) + `${f(s.revPerKmBatched, 2)} vs ${f(s.revPerKmBase, 2)}`);
  }
  console.log();
}

// ---------- multi-courier experiment: decentralised suggestions vs central VRP (upper bound) ----------
function vrpScenario(R2) {
  const area = areas[Math.floor(R2() * 3)], A = AREAS[area];
  const sc = makeScenario('v', area, R2, now); sc.active = [];
  const open = sc.open.filter(o => !o.solo).slice(0, 6);
  const couriers = [0, 1, 2].map(() => pickNear(R2, area, A.center, A.restKm) || A.center);
  return { area, open, couriers };
}
const routeKm = (pos, orders) => orders.length ? exactRoute(pos, now, orders.flatMap(o => stopsOf(o, O)), O) : { km: 0, feasible: true };
function centralVRP(v) { // exhaustive assignment (<= 3 orders per courier) + exact routes: optimal total km
  const n = v.open.length; let best = null;
  const asg = new Array(n).fill(0);
  const rec = i => {
    if (i === n) {
      let tot = 0; for (let c = 0; c < 3; c++) { const os = v.open.filter((_, j) => asg[j] === c); if (os.length > 3) return; const r = routeKm(v.couriers[c], os); if (!r.feasible) return; tot += r.km; }
      if (!best || tot < best) best = tot; return;
    }
    for (let c = 0; c < 3; c++) { asg[i] = c; rec(i + 1); }
  };
  rec(0); return best;
}
function singleOnly(v) { // today: each order served alone by the courier closest to its pickup at that moment
  const pos = v.couriers.slice(); let tot = 0;
  for (const o of v.open.slice().sort((a, b) => a.readyAt - b.readyAt)) {
    let ci = 0; pos.forEach((p, i) => { if (distanceKm(p, o.pickup) < distanceKm(pos[ci], o.pickup)) ci = i; });
    tot += distanceKm(pos[ci], o.pickup) + distanceKm(o.pickup, o.drop); pos[ci] = o.drop;
  }
  return tot;
}
function decentral(v) { // couriers (in turn) accept their best suggested batch from what is left; leftovers served singly
  let left = v.open.slice(), tot = 0; const pos = v.couriers.slice();
  for (let c = 0; c < 3 && left.length; c++) {
    const sc = { pos: pos[c], now, active: [], open: left };
    const pick = APPROACHES.exact(sc, left, 3);
    if (!pick || pick.gain <= 0.05) continue;
    const chosen = left.filter(o => pick.ids.includes(o.id)); left = left.filter(o => !pick.ids.includes(o.id));
    const r = routeKm(pos[c], chosen); tot += r.km; const last = r.seq[r.seq.length - 1]; pos[c] = last ? last.at : pos[c];
  }
  return tot + singleOnly({ open: left, couriers: pos });
}
const VR = rng(4242), vrows = [];
const NV = Math.max(30, Math.round(N / 5));
let vrpMs = [];
for (let i = 0; i < NV; i++) {
  const v = vrpScenario(VR); const s = singleOnly(v), d = decentral(v);
  const t0 = performance.now(); const c = centralVRP(v); vrpMs.push(performance.now() - t0);
  if (c != null) vrows.push({ s, d, c });
}
const pct = (a, b) => (a - b) / a * 100;
console.log(`[fleet] ${vrows.length}/${NV} scenarios with a feasible central plan (3 couriers, up to 6 open orders, no active orders)`);
console.log(`  total straight-line km — single-only: ${f(mean(vrows.map(r => r.s)), 1)}, decentralised suggestions: ${f(mean(vrows.map(r => r.d)), 1)}, central VRP optimum: ${f(mean(vrows.map(r => r.c)), 1)}`);
console.log(`  saving vs single-only — decentralised: ${f(mean(vrows.map(r => pct(r.s, r.d))))}% [${bootCI(vrows.map(r => pct(r.s, r.d)), BOOT).map(x => f(x)).join('–')}], central VRP: ${f(mean(vrows.map(r => pct(r.s, r.c))))}% [${bootCI(vrows.map(r => pct(r.s, r.c)), BOOT).map(x => f(x)).join('–')}]`);
console.log(`  central VRP compute: median ${f(q(vrpMs, .5), 0)} ms, max ${f(Math.max(...vrpMs), 0)} ms per 6-order instance (exhaustive; grows as 3^n)`);
summary.fleet = { n: vrows.length, single: mean(vrows.map(r => r.s)), decentral: mean(vrows.map(r => r.d)), central: mean(vrows.map(r => r.c)),
  decentralSavePct: mean(vrows.map(r => pct(r.s, r.d))), centralSavePct: mean(vrows.map(r => pct(r.s, r.c))), vrpMsMedian: q(vrpMs, .5), vrpMsMax: Math.max(...vrpMs) };

if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(summary, null, 1));
if (SAMPLE_OUT) writeFileSync(SAMPLE_OUT, JSON.stringify(sample));
