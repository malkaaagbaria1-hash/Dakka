// Multi-Delivery M0: road-distance check of the straight-line benchmark, using a LOCAL OSRM server only.
// Input: the synthetic sample written by md-bench.mjs --sample. No real addresses; nothing leaves this machine.
// Usage: node --no-warnings tests/bench/md-road.mjs sample.json [http://127.0.0.1:5001]
import { readFileSync } from 'node:fs';
import { distanceKm } from '../../public/geo.js';

const [file, base = 'http://127.0.0.1:5001'] = process.argv.slice(2);
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) { console.error('refusing a non-local routing server'); process.exit(2); }
const sample = JSON.parse(readFileSync(file, 'utf8'));
const MAX_SNAP_M = 250;
async function route(points) {
  const coords = points.map(p => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const r = await (await fetch(`${base}/route/v1/driving/${coords}?overview=false&steps=false`)).json();
  if (r.code !== 'Ok') return null;
  return { km: r.routes[0].distance / 1000, min: r.routes[0].duration / 60, legs: r.routes[0].legs.map(l => l.distance / 1000), snapM: Math.max(...r.waypoints.map(w => w.distance)) };
}
const straight = pts => pts.slice(1).reduce((s, p, i) => s + distanceKm(pts[i], p), 0);
const q = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))] : null; };
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const f = (x, d = 1) => x == null ? '—' : x.toFixed(d);

const rows = []; let dropped = 0; const legFactors = [];
for (const s of sample) {
  const bPts = [s.start, ...s.batched], sPts = [s.start, ...s.base];
  const rb = await route(bPts), rs = await route(sPts);
  if (!rb || !rs || rb.snapM > MAX_SNAP_M || rs.snapM > MAX_SNAP_M) { dropped++; continue; }
  for (const [pts, r] of [[bPts, rb], [sPts, rs]]) r.legs.forEach((km, i) => { const st = distanceKm(pts[i], pts[i + 1]); if (st > 0.3) legFactors.push(km / st); });
  const stB = straight(bPts), stS = straight(sPts);
  rows.push({ area: s.area, saveStraight: (stS - stB) / stS * 100, saveRoad: (rs.km - rb.km) / rs.km * 100, saveRoadKm: rs.km - rb.km, roadFactorRoute: rb.km / stB, minBatched: rb.min, minSingle: rs.min });
}
console.log(`Road check (local OSRM, car profile, free-flow — no traffic): ${rows.length} scenarios used, ${dropped} dropped (a point > ${MAX_SNAP_M} m from any road, e.g. in the sea)`);
console.log('scope    n   saving straight-line %   saving road %   (median)     road km saved   road/straight factor per leg: p10/median/p90');
for (const scope of ['all', 'dense', 'medium', 'rural']) {
  const r = scope === 'all' ? rows : rows.filter(x => x.area === scope);
  if (!r.length) continue;
  console.log(`${scope.padEnd(7)} ${String(r.length).padStart(3)}   ${f(mean(r.map(x => x.saveStraight))).padStart(8)}               ${f(mean(r.map(x => x.saveRoad))).padStart(6)}       (${f(q(r.map(x => x.saveRoad), .5))})      ${f(mean(r.map(x => x.saveRoadKm)), 2).padStart(6)}`);
}
console.log(`leg road/straight factor (legs > 0.3 km, n=${legFactors.length}): p10 ${f(q(legFactors, .1), 2)}, median ${f(q(legFactors, .5), 2)}, p90 ${f(q(legFactors, .9), 2)}, mean ${f(mean(legFactors), 2)}  (app assumes 1.30)`);
console.log(`agreement: road saving < 0 in ${rows.filter(r => r.saveRoad < 0).length}/${rows.length} scenarios; |road − straight| saving difference median ${f(q(rows.map(r => Math.abs(r.saveRoad - r.saveStraight)), .5))} points`);
console.log(`free-flow drive time of batched route (no stops, no traffic): median ${f(q(rows.map(r => r.minBatched), .5))} min, p90 ${f(q(rows.map(r => r.minBatched), .9))} min`);
