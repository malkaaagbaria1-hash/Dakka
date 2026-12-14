// Unit and property tests for public/feed-rank.js. Run: node tests/feed-rank.test.mjs
import assert from 'node:assert/strict';
import * as R from '../public/feed-rank.js';

let passed = 0;
const test = (name, fn) => { try { fn(); passed++; } catch (e) { console.error('FAIL', name); throw e; } };

const NOW = new Date(2026, 11, 14, 12, 0, 0).getTime(); // 14/12/2026 12:00 local
const POS = { lat: 32.08, lng: 34.78 };
const pad = n => String(n).padStart(2, '0');
const readyIn = min => { const d = new Date(NOW + min * 60000); return { day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }; };
// ~1 km north per 0.009 degrees of latitude.
const at = km => ({ lat: +(POS.lat + km * 0.009).toFixed(5), lng: POS.lng });
const order = (id, o = {}) => ({ id, price: 30, km: 5, fromGeo: at(2), createdAt: NOW - 5 * 60000, ...readyIn(60), ...o });
const ctx = { pos: POS, now: NOW };

test('weights are the approved ones and sum to 1', () => {
  assert.deepEqual({ ...R.WEIGHTS }, { revenue: 0.40, proximity: 0.30, waiting: 0.15, urgency: 0.15 });
  assert.equal(Math.round(Object.values(R.WEIGHTS).reduce((a, b) => a + b, 0) * 1e9) / 1e9, 1);
  assert.equal(R.DEFAULT_FEED_MODE, 'nearest');
  assert.deepEqual(R.FEED_MODES, ['nearest', 'smart', 'price']);
});

test('readyAt parses valid local dates and rejects invalid ones', () => {
  assert.equal(R.readyAt({ day: '2026-12-14', time: '12:30' }), new Date(2026, 11, 14, 12, 30).getTime());
  for (const bad of [{}, null, { day: '2026-02-31', time: '10:00' }, { day: '2026-12-14', time: '24:00' }, { day: '14/12/2026', time: '10:00' }, { day: 20261214, time: '10:00' }, { day: '2026-12-14', time: '9:5' }])
    assert.equal(R.readyAt(bad), null, JSON.stringify(bad));
});

test('score is always within [0, 1], also for garbage input', () => {
  const garbage = [{}, { price: 'abc' }, { price: -5 }, { price: 1e9 }, { km: -1 }, { km: 'x' }, { fromGeo: { lat: 'a' } }, { fromGeo: { lat: 0, lng: 0 } },
    { createdAt: 'yesterday' }, { createdAt: NOW + 3600e3 }, { createdAt: 1 }, { day: 'x', time: 'y' }, { price: Infinity, km: NaN }];
  for (const g of garbage) for (const c of [ctx, { now: NOW }, { pos: { lat: 999, lng: 0 }, now: NOW }]) {
    const s = R.scoreOrder({ id: 'g', ...g }, c).score;
    assert.ok(Number.isFinite(s) && s >= 0 && s <= 1, `${JSON.stringify(g)} -> ${s}`);
  }
});

test('missing data never boosts an order', () => {
  const full = R.scoreOrder(order('a'), ctx).score;
  for (const missing of [{ price: undefined }, { km: undefined }, { fromGeo: null }, { createdAt: undefined }, { day: undefined }])
    assert.ok(R.scoreOrder(order('a', missing), ctx).score <= full + 1e-12, JSON.stringify(missing));
});

test('monotonic: higher price, closer pickup, longer wait and sooner ready time score higher', () => {
  const s = o => R.scoreOrder(o, ctx).score;
  assert.ok(s(order('a', { price: 60 })) > s(order('a', { price: 30 })));
  assert.ok(s(order('a', { fromGeo: at(1) })) > s(order('a', { fromGeo: at(8) })));
  assert.ok(s(order('a', { createdAt: NOW - 40 * 60000 })) > s(order('a', { createdAt: NOW - 5 * 60000 })));
  assert.ok(s(order('a', readyIn(10))) > s(order('a', readyIn(120))));
  assert.ok(s(order('a', { km: 3 })) > s(order('a', { km: 20 })));
});

test('factor normalisation boundaries', () => {
  const p = o => R.scoreOrder(o, ctx).parts;
  assert.equal(p(order('a', { fromGeo: at(30) })).proximity, 0);
  assert.equal(p(order('a', { createdAt: NOW - 120 * 60000 })).waiting, 1);
  assert.equal(p(order('a', readyIn(-30))).urgency, 1);     // overdue = most urgent
  assert.equal(p(order('a', readyIn(300))).urgency, 0);
  assert.equal(p(order('a', { price: 1000, km: 1, fromGeo: at(0) })).revenue, 1);
  assert.equal(p(order('a', { price: 1, km: 50 })).revenue, 0);
});

test('without courier position proximity is dropped for everyone (weights re-normalised)', () => {
  const r = R.scoreOrder(order('a'), { now: NOW });
  assert.equal(r.parts.proximity, null);
  const p = r.parts, w = R.WEIGHTS;
  const expected = (w.revenue * p.revenue + w.waiting * p.waiting + w.urgency * p.urgency) / (w.revenue + w.waiting + w.urgency);
  assert.ok(Math.abs(r.score - expected) < 1e-12);
});

test('exact score for a hand-computed example', () => {
  // pickup 0 km, trip 4 km, price 16 -> 4 ₪/km -> revenue (4-1.5)/(6-1.5) = 0.5556; proximity 1;
  // waiting 30/60 = 0.5; ready in 90 min -> urgency 1 - 90/180 = 0.5.
  const o = { id: 'x', price: 16, km: 4, fromGeo: POS, createdAt: NOW - 30 * 60000, ...readyIn(90) };
  const r = R.scoreOrder(o, ctx);
  assert.ok(Math.abs(r.score - (0.4 * (2.5 / 4.5) + 0.3 * 1 + 0.15 * 0.5 + 0.15 * 0.5)) < 1e-9, String(r.score));
});

test('nearest mode: by pickup distance, unknown last, matches the previous app behaviour', () => {
  const list = [order('far', { fromGeo: at(9) }), order('none', { fromGeo: null }), order('near', { fromGeo: at(1) }), order('mid', { fromGeo: at(4) })];
  assert.deepEqual(R.rankOrders(list, { ...ctx, mode: 'nearest' }).map(e => e.order.id), ['near', 'mid', 'far', 'none']);
  // Without position: newest first (as before).
  const t = [order('old', { createdAt: NOW - 50 * 60000 }), order('new', { createdAt: NOW - 1 * 60000 }), order('mid', { createdAt: NOW - 20 * 60000 })];
  assert.deepEqual(R.rankOrders(t, { now: NOW, mode: 'nearest' }).map(e => e.order.id), ['new', 'mid', 'old']);
});

test('price mode: highest first, invalid prices last, ties by distance', () => {
  const list = [order('p20', { price: 20 }), order('bad', { price: 'x' }), order('p50far', { price: 50, fromGeo: at(9) }), order('p50near', { price: 50, fromGeo: at(1) })];
  assert.deepEqual(R.rankOrders(list, { ...ctx, mode: 'price' }).map(e => e.order.id), ['p50near', 'p50far', 'p20', 'bad']);
});

test('smart mode: a well-paid nearby order beats a cheap one; unknown mode falls back to nearest', () => {
  const list = [order('cheapNear', { price: 15, fromGeo: at(0.5) }), order('goodNear', { price: 60, fromGeo: at(1.5) }), order('goodFar', { price: 60, fromGeo: at(14) })];
  const ids = R.rankOrders(list, { ...ctx, mode: 'smart' }).map(e => e.order.id);
  assert.equal(ids[0], 'goodNear');
  assert.deepEqual(R.rankOrders(list, { ...ctx, mode: 'bogus' }).map(e => e.order.id), ['cheapNear', 'goodNear', 'goodFar']);
});

test('ranking is deterministic, does not mutate input, removes duplicates and nulls', () => {
  const list = [order('b'), null, order('a'), order('a'), 'x', order('c')];
  const copy = JSON.stringify(list);
  const r1 = R.rankOrders(list, { ...ctx, mode: 'smart' }).map(e => e.order.id);
  const r2 = R.rankOrders([...list].reverse(), { ...ctx, mode: 'smart' }).map(e => e.order.id);
  assert.deepEqual(r1, ['a', 'b', 'c']);
  assert.deepEqual(r2, r1);
  assert.equal(JSON.stringify(list), copy);
  assert.deepEqual(R.rankOrders(null), []);
});

test('badges: explain strongest factors, at most 2, values rounded', () => {
  const e = R.rankOrders([order('x', { price: 80, km: 3, fromGeo: at(1), createdAt: NOW - 45 * 60000, ...readyIn(5) })], { ...ctx, mode: 'smart' })[0];
  assert.ok(e.badges.length <= 2 && e.badges.length > 0);
  for (const b of e.badges) assert.ok(['revenue', 'near', 'urgent', 'waiting'].includes(b.key) && Number.isFinite(b.value));
  assert.equal(e.badges[0].key, 'revenue');
  const none = R.rankOrders([order('y', { price: 5, km: 30, fromGeo: at(12), createdAt: NOW, ...readyIn(300) })], { ...ctx, mode: 'smart' })[0];
  assert.deepEqual(none.badges, []);
});

test('privacy: ranking reads only public order fields', () => {
  const touched = new Set();
  const o = new Proxy(order('p'), { get(t, k) { if (typeof k === 'string') touched.add(k); return t[k]; } });
  R.rankOrders([o], { ...ctx, mode: 'smart' });
  for (const k of touched) assert.ok(['id', 'price', 'km', 'fromGeo', 'createdAt', 'day', 'time'].includes(k), 'reads ' + k);
});

console.log(`feed-rank.test.mjs: ${passed} tests passed`);
