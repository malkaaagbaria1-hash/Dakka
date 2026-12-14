// Unit tests for public/route-plan.js (Multi-Delivery M1). Synthetic coordinates only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULTS, stopsOf, evaluate, exactRoute, nearestNeighborRoute, insertionRoute, sequentialBaseline,
  capacityState, suggestBatches, trackingVisibility } from '../public/route-plan.js';

const NOW = Date.UTC(2026, 11, 14, 12, 0);
const C = { lat: 32.08, lng: 34.78 };
const off = (dxKm, dyKm, c = C) => ({ lat: c.lat + dyKm / 111.2, lng: c.lng + dxKm / (111.2 * Math.cos(c.lat * Math.PI / 180)) });
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const order = (id, p, q, extra = {}) => ({ id, status: 'open', pickup: p, drop: q, readyAt: NOW, price: 30, ...extra });

function brute(start, now, stops, o) {
  let best = null;
  const perm = (arr, acc) => {
    if (!arr.length) {
      const seen = new Set(); const hasP = new Set(acc.filter(s => s.kind === 'P').map(s => s.id));
      for (const s of acc) { if (s.kind === 'D' && hasP.has(s.id) && !seen.has(s.id)) return; if (s.kind === 'P') seen.add(s.id); }
      const ev = evaluate(start, now, acc, o);
      if (!best || (ev.feasible !== best.feasible ? ev.feasible : (ev.feasible ? ev.km < best.km - 1e-9 : ev.lateMin < best.lateMin - 1e-9))) best = ev;
      return;
    }
    arr.forEach((s, i) => perm([...arr.slice(0, i), ...arr.slice(i + 1)], [...acc, s]));
  };
  perm(stops, []); return best;
}

test('stops: picked orders only need the drop-off; unknown drop-off becomes one fused leg', () => {
  assert.deepEqual(stopsOf({ id: 'a', status: 'picked', pickup: C, drop: off(2, 0), readyAt: NOW }).map(s => s.kind), ['D']);
  assert.deepEqual(stopsOf(order('b', C, off(1, 1))).map(s => s.kind), ['P', 'D']);
  const l = stopsOf({ id: 'c', status: 'open', pickup: C, drop: null, km: 13, readyAt: NOW });
  assert.equal(l.length, 1); assert.equal(l[0].kind, 'L'); assert.ok(Math.abs(l[0].len - 10) < 1e-9);
});

test('exact enumeration equals an independent brute force on 300 random instances', () => {
  for (let t = 0; t < 300; t++) {
    const n = 1 + Math.floor(rnd() * 3), orders = [];
    for (let i = 0; i < n; i++) orders.push(order('o' + i, off(rnd() * 8 - 4, rnd() * 8 - 4), off(rnd() * 8 - 4, rnd() * 8 - 4),
      { status: rnd() < 0.3 ? 'picked' : 'taken', readyAt: NOW + Math.floor(rnd() * 30) * 60000 }));
    const stops = orders.flatMap(o => stopsOf(o)), start = off(rnd() * 4 - 2, rnd() * 4 - 2);
    const ex = exactRoute(start, NOW, stops), br = brute(start, NOW, stops, DEFAULTS);
    assert.equal(ex.feasible, br.feasible, 'feasibility #' + t);
    if (ex.feasible) assert.ok(Math.abs(ex.km - br.km) < 1e-9, `km #${t}: ${ex.km} vs ${br.km}`);
    else assert.ok(Math.abs(ex.lateMin - br.lateMin) < 1e-9);
  }
});

test('feasibleOnly mode returns the same optimum when a feasible route exists, and feasible:false otherwise', () => {
  for (let t = 0; t < 300; t++) {
    const orders = [0, 1, 2].map(i => order('o' + i, off(rnd() * 10 - 5, rnd() * 10 - 5), off(rnd() * 10 - 5, rnd() * 10 - 5), { readyAt: NOW + Math.floor(rnd() * 30) * 60000 }));
    const stops = orders.flatMap(o => stopsOf(o)), full = exactRoute(C, NOW, stops), fo = exactRoute(C, NOW, stops, DEFAULTS, true);
    assert.equal(fo.feasible, full.feasible);
    if (full.feasible) assert.ok(Math.abs(fo.km - full.km) < 1e-9); else assert.equal(fo.seq.length, 0);
  }
});

test('every route respects pickup-before-delivery (exact, nearest neighbour, insertion)', () => {
  for (let t = 0; t < 100; t++) {
    const orders = [0, 1, 2].map(i => order('o' + i, off(rnd() * 8 - 4, rnd() * 8 - 4), off(rnd() * 8 - 4, rnd() * 8 - 4)));
    const stops = orders.flatMap(o => stopsOf(o));
    for (const r of [exactRoute(C, NOW, stops), nearestNeighborRoute(C, NOW, stops), insertionRoute(C, NOW, [], orders)]) {
      const seen = new Set();
      for (const s of r.seq) { if (s.kind === 'D') assert.ok(seen.has(s.id), 'drop before pickup'); if (s.kind === 'P') seen.add(s.id); }
      assert.equal(r.seq.length, 6);
    }
  }
});

test('heuristics never beat the exact optimum when they are feasible', () => {
  for (let t = 0; t < 200; t++) {
    const orders = [0, 1, 2].map(i => order('o' + i, off(rnd() * 8 - 4, rnd() * 8 - 4), off(rnd() * 8 - 4, rnd() * 8 - 4)));
    const stops = orders.flatMap(o => stopsOf(o)), ex = exactRoute(C, NOW, stops);
    for (const h of [nearestNeighborRoute(C, NOW, stops), insertionRoute(C, NOW, [], orders)])
      if (h.feasible) { assert.ok(ex.feasible); assert.ok(ex.km <= h.km + 1e-9); }
  }
});

test('deadline window is an estimate and is enforced in planning', () => {
  const far = order('far', off(30, 0), off(60, 0)); // ~90 km: cannot fit 45 min at 25 km/h
  const r = exactRoute(C, NOW, stopsOf(far));
  assert.equal(r.feasible, false); assert.equal(r.estimated, true); assert.ok(r.lateMin > 0);
  const s = suggestBatches({ pos: C, now: NOW }, [], [far]); assert.equal(s.suggestions.length, 0);
});

test('capacity: max 3, legacy couriers above the cap are not locked, solo blocks batching', () => {
  const a = i => ({ id: 'a' + i, status: 'taken', pickup: off(i, 0), drop: off(i, 1), readyAt: NOW });
  assert.deepEqual(capacityState([a(1), a(2)]), { canAdd: true, free: 1, reason: '' });
  assert.equal(capacityState([a(1), a(2), a(3)]).reason, 'full');
  assert.equal(capacityState([a(1), a(2), a(3), a(4)]).reason, 'over-capacity-legacy');
  assert.equal(capacityState([{ ...a(1), solo: true }]).reason, 'active-solo');
  const cands = [order('c1', off(0.5, 0), off(1, 1)), order('c2', off(0.2, 0.2), off(1.2, 1))];
  assert.equal(suggestBatches({ pos: C, now: NOW }, [a(1), a(2), a(3), a(4)], cands).suggestions.length, 0);
});

test('suggestions: only open, non-solo, not already mine; size within free capacity; never an accept action', () => {
  const act = [{ id: 'm1', status: 'picked', pickup: C, drop: off(3, 0), readyAt: NOW }];
  const cands = [order('c1', off(0.3, 0), off(3.2, 0.2)), order('c2', off(0.4, 0.1), off(2.8, -0.3)), order('solo', off(0.1, 0), off(3, 0), { solo: true }),
    order('taken', off(0.1, 0), off(3, 0), { status: 'taken' }), { ...act[0], status: 'open' }, order('far', off(40, 0), off(41, 0))];
  const { suggestions, capacity } = suggestBatches({ pos: C, now: NOW }, act, cands);
  assert.equal(capacity.free, 2); assert.ok(suggestions.length > 0);
  for (const s of suggestions) {
    assert.ok(s.orderIds.length <= 2); assert.ok(s.orderIds.every(id => ['c1', 'c2'].includes(id)));
    assert.equal(s.estimated, true); assert.ok(!('accept' in s) && !Object.values(s).some(v => typeof v === 'function'));
  }
  assert.deepEqual(suggestions[0].orderIds.sort(), ['c1', 'c2']); // both along the same way: best saving
});

test('inputs are not mutated and results are deterministic', () => {
  const act = [{ id: 'm1', status: 'taken', pickup: off(0.5, 0.5), drop: off(3, 0), readyAt: NOW }];
  const cands = [order('c1', off(0.3, 0), off(3.2, 0.2)), order('c2', off(0.4, 0.1), off(2.8, -0.3))];
  const snap = JSON.stringify([act, cands]);
  const r1 = suggestBatches({ pos: C, now: NOW }, act, cands), r2 = suggestBatches({ pos: C, now: NOW }, act, cands);
  assert.equal(JSON.stringify([act, cands]), snap); assert.deepEqual(r1, r2);
});

test('sequential baseline = the current single-delivery workflow (never shorter than the optimum)', () => {
  for (let t = 0; t < 100; t++) {
    const orders = [0, 1].map(i => order('o' + i, off(rnd() * 6 - 3, rnd() * 6 - 3), off(rnd() * 6 - 3, rnd() * 6 - 3)));
    const base = sequentialBaseline(C, NOW, [], orders), ex = exactRoute(C, NOW, orders.flatMap(o => stopsOf(o)));
    if (base.feasible) assert.ok(ex.km <= base.km + 1e-9);
  }
});

test('tracking visibility: position only when the next stop is this customer\'s drop-off', () => {
  const rem = [{ id: 'A', kind: 'D' }, { id: 'B', kind: 'P' }, { id: 'B', kind: 'D' }];
  assert.deepEqual(trackingVisibility(rem, 'A'), { share: true, stopsBefore: 0 });
  assert.deepEqual(trackingVisibility(rem, 'B'), { share: false, stopsBefore: 2 });
  assert.deepEqual(trackingVisibility(rem, 'X'), { share: false, stopsBefore: null });
  assert.deepEqual(trackingVisibility([{ id: 'B', kind: 'P' }, { id: 'B', kind: 'D' }], 'B'), { share: false, stopsBefore: 1 });
});

test('performance: 3 active-capable courier, 40 candidates, well under 50 ms', () => {
  const act = [{ id: 'm1', status: 'taken', pickup: off(0.5, 0.5), drop: off(3, 0), readyAt: NOW }];
  const cands = Array.from({ length: 40 }, (_, i) => order('c' + i, off(rnd() * 6 - 3, rnd() * 6 - 3), off(rnd() * 8 - 4, rnd() * 8 - 4), { readyAt: NOW + i * 60000 }));
  const t0 = performance.now(); suggestBatches({ pos: C, now: NOW }, act, cands); const ms = performance.now() - t0;
  assert.ok(ms < 50, ms.toFixed(1) + ' ms');
});

test('module isolation: no network, storage, Firestore or DOM; only imports ./geo.js', () => {
  const src = readFileSync(new URL('../public/route-plan.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'localStorage', 'sessionStorage', 'indexedDB', 'firebase', 'firestore', 'document.', 'window.', 'console.', 'runTransaction', 'take('])
    assert.ok(!src.includes(bad), bad);
  const imports = [...src.matchAll(/^\s*import\s.*from\s+'([^']+)'/gm)].map(m => m[1]);
  assert.deepEqual(imports, ['./geo.js']);
});
