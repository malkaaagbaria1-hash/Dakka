// Builds tests/fixtures/md-points.json: synthetic ON-ROAD points per area, plus road/straight factors and
// free-flow speeds measured on random synthetic pairs. Uses a LOCAL OSRM server only (no external service).
// Random coordinates are snapped to the nearest road; they are not addresses and contain no personal data.
// Usage: node --no-warnings tests/bench/md-make-points.mjs [http://127.0.0.1:5001]
import { writeFileSync } from 'node:fs';
import { distanceKm } from '../../public/geo.js';

const base = process.argv[2] || 'http://127.0.0.1:5001';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) { console.error('refusing a non-local routing server'); process.exit(2); }
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const AREAS = { dense: { center: { lat: 32.075, lng: 34.781 }, km: 9 }, medium: { center: { lat: 32.800, lng: 34.990 }, km: 11 }, rural: { center: { lat: 32.920, lng: 35.300 }, km: 25 } };
const move = (p, km, deg) => { const b = deg * Math.PI / 180; return { lat: p.lat + km * Math.cos(b) / 111.2, lng: p.lng + km * Math.sin(b) / (111.2 * Math.cos(p.lat * Math.PI / 180)) }; };
const R = rng(31337), MAX_SNAP_M = 150, PER_AREA = 1500;
const out = { meta: { created: '2026-12-14', source: 'random synthetic coordinates snapped with a local OSRM (car profile, OpenStreetMap Israel extract)', maxSnapM: MAX_SNAP_M }, areas: {} };
for (const [name, A] of Object.entries(AREAS)) {
  const pts = []; let tried = 0;
  while (pts.length < PER_AREA && tried < PER_AREA * 6) {
    tried++; const p = move(A.center, A.km * Math.sqrt(R()), R() * 360);
    const r = await (await fetch(`${base}/nearest/v1/driving/${p.lng.toFixed(6)},${p.lat.toFixed(6)}?number=1`)).json();
    if (r.code !== 'Ok' || r.waypoints[0].distance > MAX_SNAP_M) continue;
    const [lng, lat] = r.waypoints[0].location; pts.push([+lat.toFixed(5), +lng.toFixed(5)]);
  }
  // calibration: random pairs 0.5-15 km apart
  const factors = [], speeds = [];
  for (let i = 0; i < 400; i++) {
    const a = pts[Math.floor(R() * pts.length)], b = pts[Math.floor(R() * pts.length)];
    const st = distanceKm({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] }); if (st < 0.5 || st > 15) continue;
    const r = await (await fetch(`${base}/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=false`)).json();
    if (r.code !== 'Ok') continue;
    factors.push(+(r.routes[0].distance / 1000 / st).toFixed(3)); speeds.push(+((r.routes[0].distance / 1000) / (r.routes[0].duration / 3600)).toFixed(1));
  }
  out.areas[name] = { center: A.center, acceptRate: +(pts.length / tried).toFixed(3), points: pts, roadFactors: factors, freeFlowKmh: speeds };
  const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
  console.log(`${name}: ${pts.length} on-road points (${(pts.length / tried * 100).toFixed(0)}% of random points within ${MAX_SNAP_M} m of a road); road/straight factor p10/median/p90 ${q(factors, .1)}/${q(factors, .5)}/${q(factors, .9)} (n=${factors.length}); free-flow km/h median ${q(speeds, .5)}`);
}
writeFileSync(new URL('../fixtures/md-points.json', import.meta.url), JSON.stringify(out));
