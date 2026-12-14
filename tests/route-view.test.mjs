// Unit tests: M3 route for already-accepted orders (synthetic coordinates).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeInput, validSequence, optimizeRoute, moveStop, reconcileRoute, timeline, navLinks, readyAtOf, stopKey, MAX_EXACT_STOPS } from '../public/route-view.js';
import { DEFAULTS } from '../public/route-plan.js';

const ME = 'c1', NOW = new Date(2026, 11, 14, 12, 0).getTime();
const pt = (dx, dy) => ({ lat: 32.08 + dy * 0.009, lng: 34.78 + dx * 0.0106 }); // ~1 km grid
const ord = (id, status = 'taken', extra = {}) => ({ id, status, courier: ME, day: '2026-12-14', time: '12:00', rest: 'R' + id, ...extra });
const contact = (from, to) => ({ from: 'addr ' + from, to: 'addr ' + to, fromGeo: from && pt(...from), toGeo: to && pt(...to) });
const keys = seq => seq.map(stopKey);

// brute force over all permutations, for comparison
function brute(start, stops) {
  let best = null;
  const perm = (a, k = 0) => { if (k === a.length) { if (!validSequence(a)) return; const t = timeline(start, NOW, a); if (!best || (t.feasible !== best.feasible ? t.feasible : (t.feasible ? t.km < best.km - 1e-9 : t.lateMin < best.lateMin - 1e-9))) best = { seq: a.slice(), ...t }; return; }
    for (let i = k; i < a.length; i++) { [a[k], a[i]] = [a[i], a[k]]; perm(a, k + 1); [a[k], a[i]] = [a[i], a[k]]; } };
  perm(stops.slice()); return best;
}

test('only the courier\'s accepted orders; exact coordinates only from the private contact', () => {
  const orders = [ord('a'), ord('b', 'picked'), { ...ord('o', 'open'), courier: null }, { ...ord('x'), courier: 'other' }, ord('d', 'delivered'), ord('c', 'cancelled'),
    { ...ord('pub'), fromGeo: pt(9, 9), toGeo: null }];
  const { active, stops, unplaced } = routeInput(orders, { a: contact([0, 0], [2, 0]), b: contact([1, 1], [3, 3]) }, ME);
  assert.deepEqual(active.map(x => x.id), ['a', 'b', 'pub']);
  assert.deepEqual(keys(stops), ['a:P', 'a:D', 'b:D']);              // picked order: drop-off only
  assert.deepEqual(keys(unplaced), ['pub:P', 'pub:D']);              // public rounded coords are NOT used
});
test('missing coordinates: unknown pickup keeps the whole order out; unknown drop-off is unplaced', () => {
  const { stops, unplaced } = routeInput([ord('a'), ord('b'), ord('c', 'picked')], { a: contact(null, [1, 1]), b: contact([0, 0], null), c: contact([0, 0], null) }, ME);
  assert.deepEqual(keys(stops), ['b:P']);
  assert.deepEqual(keys(unplaced), ['a:P', 'a:D', 'b:D', 'c:D']);
});
test('optimized route equals brute force and respects pickup before delivery (300 random instances)', () => {
  let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 300; n++) {
    const k = 1 + Math.floor(r() * 3), orders = [], contacts = {};
    for (let i = 0; i < k; i++) { const id = 'o' + i; orders.push(ord(id, r() < 0.3 ? 'picked' : 'taken', { time: r() < 0.5 ? '12:00' : '12:20' })); contacts[id] = contact([r() * 8, r() * 8], [r() * 8, r() * 8]); }
    const { stops } = routeInput(orders, contacts, ME), start = pt(r() * 8, r() * 8);
    const a = optimizeRoute(start, NOW, stops), b = brute(start, stops);
    assert.ok(validSequence(a.seq)); assert.equal(a.seq.length, stops.length);
    assert.ok(Math.abs(a.km - b.km) < 1e-9 && a.feasible === b.feasible, `instance ${n}`);
  }
});
test('direct-delivery-only order is never interrupted, and once picked up its drop-off comes first', () => {
  const orders = [ord('s', 'taken', { solo: true }), ord('a')];
  const contacts = { s: contact([0, 0], [8, 0]), a: contact([1, 0], [2, 0]) };
  const { stops } = routeInput(orders, contacts, ME);
  const r = optimizeRoute(pt(0, 0), NOW, stops);
  const i = keys(r.seq).indexOf('s:P'); assert.equal(keys(r.seq)[i + 1], 's:D');
  const picked = routeInput([ord('s', 'picked', { solo: true }), ord('a')], contacts, ME);
  assert.equal(keys(optimizeRoute(pt(1, 0), NOW, picked.stops).seq)[0], 's:D');
  assert.equal(validSequence([picked.stops[1], picked.stops[0], picked.stops[2]]), false);
});
test('manual moves keep the rules', () => {
  const { stops } = routeInput([ord('a'), ord('b')], { a: contact([0, 0], [1, 0]), b: contact([2, 0], [3, 0]) }, ME);
  const seq = optimizeRoute(pt(0, 0), NOW, stops).seq;              // a:P a:D b:P b:D
  assert.deepEqual(keys(seq), ['a:P', 'a:D', 'b:P', 'b:D']);
  assert.equal(moveStop(seq, 0, +1), null);                          // a:D before a:P
  assert.deepEqual(keys(moveStop(seq, 2, -1)), ['a:P', 'b:P', 'a:D', 'b:D']);
  assert.equal(moveStop(seq, 0, -1), null); assert.equal(moveStop(seq, 3, +1), null);
  const solo = routeInput([ord('s', 'taken', { solo: true }), ord('a')], { s: contact([0, 0], [1, 0]), a: contact([2, 0], [3, 0]) }, ME).stops;
  const sseq = optimizeRoute(pt(0, 0), NOW, solo).seq;               // s:P s:D a:P a:D
  assert.equal(moveStop(sseq, 2, -1), null);                         // would put a:P inside the direct delivery
});
test('manual order survives updates: delivered stops drop out, new orders inserted, cancellations removed', () => {
  const contacts = { a: contact([0, 0], [1, 0]), b: contact([2, 0], [3, 0]), c: contact([4, 0], [5, 0]) };
  const saved = ['b:P', 'a:P', 'b:D', 'a:D'];
  let st = routeInput([ord('a'), ord('b')], contacts, ME).stops;
  let r = reconcileRoute(saved, pt(0, 0), NOW, st); assert.equal(r.mode, 'manual'); assert.deepEqual(keys(r.seq), saved);
  st = routeInput([ord('a'), ord('b', 'picked')], contacts, ME).stops;   // b picked up
  r = reconcileRoute(saved, pt(2, 0), NOW, st); assert.deepEqual(keys(r.seq), ['a:P', 'b:D', 'a:D']);
  st = routeInput([ord('a'), ord('b', 'cancelled'), ord('c')], contacts, ME).stops; // b cancelled, c accepted
  r = reconcileRoute(saved, pt(0, 0), NOW, st); assert.equal(r.mode, 'manual');
  assert.deepEqual(keys(r.seq).filter(k => k.startsWith('a')), ['a:P', 'a:D']); assert.ok(validSequence(r.seq) && r.seq.length === 4);
  st = routeInput([ord('a', 'delivered'), ord('c')], contacts, ME).stops; // nothing saved left
  r = reconcileRoute(saved, pt(0, 0), NOW, st); assert.equal(r.mode, 'auto');
  // a saved order that became invalid (solo picked up while another stop was first) is reset
  const sc = { s: contact([0, 0], [1, 0]), a: contact([2, 0], [3, 0]) };
  st = routeInput([ord('s', 'picked', { solo: true }), ord('a')], sc, ME).stops;
  r = reconcileRoute(['a:P', 's:D', 'a:D'], pt(0, 0), NOW, st); assert.equal(r.reset, true); assert.equal(keys(r.seq)[0], 's:D');
});
test('legacy over-capacity couriers: exact up to 5 orders, greedy beyond, always valid', () => {
  const mk = n => { const orders = [], c = {}; for (let i = 0; i < n; i++) { orders.push(ord('L' + i)); c['L' + i] = contact([i, 0], [i, 2]); } return routeInput(orders, c, ME).stops; };
  const five = mk(5); assert.equal(five.length, MAX_EXACT_STOPS);
  const t0 = Date.now(); const r5 = optimizeRoute(pt(0, 0), NOW, five); assert.ok(validSequence(r5.seq) && r5.seq.length === 10);
  assert.ok(Date.now() - t0 < 5000);
  const r7 = optimizeRoute(pt(0, 0), NOW, mk(7)); assert.ok(validSequence(r7.seq) && r7.seq.length === 14);
});
test('estimates: straight-line km, unknown start counts from the first stop, labelled as estimates', () => {
  const { stops } = routeInput([ord('a')], { a: contact([0, 0], [3, 4]) }, ME);
  const t = timeline(null, NOW, stops);
  assert.equal(t.rows[0].legKm, 0); assert.ok(Math.abs(t.km - Math.hypot(3 * 1.0, 4 * 1.0)) < 0.2); assert.equal(t.estimated, true);
  const expect = ((t.rows[1].legKm * DEFAULTS.roadFactor / DEFAULTS.speedKmh) * 60 + DEFAULTS.serviceMin) * 60000;
  assert.ok(Math.abs((t.rows[1].eta - t.rows[0].eta) - expect) < 1, 'drop-off ETA = service at pickup + estimated leg');
  assert.ok(t.rows[0].eta >= readyAtOf(ord('a')));
  assert.ok(Number.isNaN(readyAtOf({ day: 'x', time: '12:00' })));
});
test('navigation per stop: address text first, else exact coordinates, else none', () => {
  assert.match(navLinks({ text: 'Herzl 1', at: pt(0, 0) }).waze, /q=Herzl%201/);
  assert.match(navLinks({ text: '', at: pt(0, 0) }).gmaps, /destination=32\.080000,34\.780000/);
  assert.equal(navLinks({ text: '', at: null }), null);
});

// M4 stabilization: the starting position is used only when valid, recent and precise (no distance limit).
import { usableStart, POS_LIMITS } from '../public/route-view.js';
test('usableStart: missing, invalid, stale, future, imprecise positions are never used; far valid ones are', () => {
  const now = Date.UTC(2026, 11, 14, 12), ok = { lat: 32.08, lng: 34.78, acc: 20, at: now - 60000 };
  assert.deepEqual(usableStart(ok, now), { start: { lat: 32.08, lng: 34.78 }, reason: 'ok' });
  assert.equal(usableStart(null, now).reason, 'missing');
  for (const bad of [{ lat: NaN, lng: 1 }, { lat: 0, lng: 0 }, { lat: 95, lng: 1 }, { lat: '32', lng: 34 }]) assert.equal(usableStart({ ...ok, ...bad }, now).reason, 'invalid');
  assert.equal(usableStart({ ...ok, at: now - (POS_LIMITS.maxAgeMin * 60000 + 1) }, now).reason, 'stale');
  assert.equal(usableStart({ ...ok, at: undefined }, now).reason, 'stale');
  assert.equal(usableStart({ ...ok, at: now + 5 * 60000 }, now).reason, 'stale');
  assert.equal(usableStart({ ...ok, acc: POS_LIMITS.maxAccuracyM + 1 }, now).reason, 'inaccurate');
  assert.equal(usableStart({ ...ok, acc: undefined }, now).reason, 'inaccurate');
  const far = { lat: 51.5, lng: -0.12, acc: 15, at: now };           // ~3,600 km away but a real, precise fix
  assert.equal(usableStart(far, now).reason, 'ok', 'no arbitrary distance limit');
});
test('route card start: missing/stale/imprecise position gives no first leg (timeline from stop 1)', () => {
  const now = Date.UTC(2026, 11, 14, 12);
  const stops = [{ id: 'a', kind: 'P', at: { lat: 32.08, lng: 34.78 } }, { id: 'a', kind: 'D', at: { lat: 32.1, lng: 34.8 } }];
  const r = timeline(usableStart({ lat: 10, lng: 10, acc: 50000, at: now }, now).start, now, stops);
  assert.equal(r.rows[0].legKm, 0, 'imprecise start ignored: first leg is 0, not thousands of km');
});
