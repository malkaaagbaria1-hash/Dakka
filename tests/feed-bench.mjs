// Smart Feed benchmark on SYNTHETIC data only (no Firestore, no network). Run: npm run bench:feed
// 1) Ranking cost: time to rank N open orders in the browser-side function.
// 2) Dispatch simulation: couriers repeatedly take the top order of their feed; compares the
//    Nearest, Smart and Price modes on courier earnings per km and on order waiting times.
// The simulation is a model with stated assumptions, not a prediction of real behaviour.
import * as R from '../public/feed-rank.js';
import * as G from '../public/geo.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const CENTER = { lat: 32.08, lng: 34.78 };
function pointWithin(km, rand) { // uniform in a disc
  const r = km * Math.sqrt(rand()), a = rand() * 2 * Math.PI;
  return { lat: CENTER.lat + (r * Math.cos(a)) / 110.574, lng: CENTER.lng + (r * Math.sin(a)) / (111.320 * Math.cos(CENTER.lat * Math.PI / 180)) };
}
const pad = n => String(n).padStart(2, '0');
const dayTime = ms => { const d = new Date(ms); return { day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }; };
const T0 = new Date(2026, 11, 14, 10, 0, 0).getTime();
// Same formula as fairPrice() in public/index.html (the price the app suggests to senders).
const fairPrice = km => Math.max(20, Math.round((15 + 3.5 * Math.min(km, 10) + 2 * Math.max(0, km - 10)) / 5) * 5);
function makeOrder(i, now, rand) {
  const trip = 1 + rand() * 19;
  // Senders do not always accept the suggestion: actual price = suggested × 0.7–1.5.
  const price = Math.max(15, Math.round(fairPrice(Math.round(trip)) * (0.7 + rand() * 0.8)));
  return { id: 'o' + i, price, km: Math.round(trip), fromGeo: G.roundPublic(pointWithin(14, rand)), createdAt: now, ...dayTime(now + Math.floor(rand() * 120) * 60000) };
}
const pct = (arr, p) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };
const mean = arr => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

// ---------- 1) Ranking cost ----------
console.log('## 1. Ranking cost (this machine, Node ' + process.version + ')\n');
console.log('| Open orders | Mode | Median ms per ranking | p95 ms |');
console.log('|---|---|---|---|');
for (const n of [100, 300, 1000]) {
  const rand = rng(7 + n), list = Array.from({ length: n }, (_, i) => makeOrder(i, T0 - Math.floor(rand() * 60) * 60000, rand));
  for (const mode of R.FEED_MODES) {
    const times = [];
    for (let k = 0; k < 60; k++) { const t = performance.now(); R.rankOrders(list, { mode, pos: CENTER, now: T0, proximityKm: 15 }); times.push(performance.now() - t); }
    times.splice(0, 10); // warm-up
    console.log(`| ${n} | ${mode} | ${pct(times, 0.5).toFixed(2)} | ${pct(times, 0.95).toFixed(2)} |`);
  }
}

// ---------- 2) Dispatch simulation ----------
const MINUTES = 240, RADIUS = 15;
function simulate(mode, seed, orderRate, courierRate) {
  const rand = rng(seed);
  let open = [], next = 0;
  const taken = [];
  for (let m = 0; m < MINUTES; m++) {
    const now = T0 + m * 60000;
    // Arrivals: Bernoulli approximation of a Poisson process, possibly several per minute.
    for (let k = 0; k < 4; k++) if (rand() < orderRate / 4) open.push(makeOrder(next++, now, rand));
    for (let k = 0; k < 4; k++) if (rand() < courierRate / 4) {
      const pos = pointWithin(10, rand);
      const visible = open.filter(o => { const d = G.distanceKm(pos, o.fromGeo); return d != null && d <= RADIUS; });
      if (!visible.length) continue;
      const top = R.rankOrders(visible, { mode, pos, now, proximityKm: RADIUS })[0];
      const o = top.order, pickup = G.distanceKm(pos, o.fromGeo);
      taken.push({ wait: (now - o.createdAt) / 60000, pickup, rpk: o.price / Math.max(1, pickup + o.km), price: o.price });
      open = open.filter(x => x.id !== o.id);
    }
  }
  const leftAges = open.map(o => (T0 + MINUTES * 60000 - o.createdAt) / 60000);
  return { created: next, taken: taken.length, left: open.length, leftOver60: leftAges.filter(a => a > 60).length,
    rpk: mean(taken.map(t => t.rpk)), pickup: mean(taken.map(t => t.pickup)), price: mean(taken.map(t => t.price)),
    waitMean: mean(taken.map(t => t.wait)), waitP95: pct(taken.map(t => t.wait), 0.95), waitMax: Math.max(0, ...taken.map(t => t.wait), ...leftAges) };
}
console.log('\n## 2. Dispatch simulation (synthetic; 240 min; orders and couriers within ~15 km of Tel Aviv)\n');
console.log('Each free courier takes the TOP order of their feed (within 15 km). Averages over 20 seeds.\n');
console.log('| Load | Mode | Orders taken / created | Avg courier ₪/km | Avg pickup km | Avg price ₪ | Avg wait min | p95 wait min | Max wait min | Left open >60 min at end |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const [label, orderRate, courierRate] of [['Balanced (0.5 orders/min, 0.55 couriers/min)', 0.5, 0.55], ['Busy (0.8 orders/min, 0.6 couriers/min)', 0.8, 0.6]]) {
  for (const mode of R.FEED_MODES) {
    const runs = Array.from({ length: 20 }, (_, i) => simulate(mode, 1000 + i, orderRate, courierRate));
    const avg = k => mean(runs.map(r => r[k]));
    console.log(`| ${label} | ${mode} | ${avg('taken').toFixed(0)} / ${avg('created').toFixed(0)} | ${avg('rpk').toFixed(2)} | ${avg('pickup').toFixed(2)} | ${avg('price').toFixed(1)} | ${avg('waitMean').toFixed(1)} | ${avg('waitP95').toFixed(1)} | ${avg('waitMax').toFixed(1)} | ${avg('leftOver60').toFixed(1)} |`);
  }
}
console.log('\nAssumptions: price = app fairPrice(trip km) × U(0.7, 1.5); ready time 0–120 min after creation; courier positions uniform within 10 km;');
console.log('couriers always accept the top-ranked order; straight-line distances. Real courier behaviour will differ.');
