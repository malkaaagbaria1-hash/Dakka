// Unit tests: active-order list migration plan (pure) and the planner's safety margin default.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planLoads, migrateLoads, setStrict, MAX_ACTIVE, RULE_KEPT } from '../tools/loads-migration.mjs';
import { DEFAULTS, stopsOf } from '../public/route-plan.js';

const o = (id, courier, status = 'taken', takenAt = 0, solo = false) => ({ id, courier, status, takenAt, solo });

test('lists follow the orders, sorted by acceptance time', () => {
  const p = planLoads({ active: [o('b', 'k', 'picked', 2), o('a', 'k', 'taken', 1), o('c', 'm')], loads: new Map(), tracks: new Map() });
  assert.deepEqual(p.writes, [{ uid: 'k', ids: ['a', 'b'] }, { uid: 'm', ids: ['c'] }]);
});
test('complete lists are left alone (idempotent); stale and orphan lists are rewritten', () => {
  const loads = new Map([['k', ['b', 'a']], ['m', ['c', 'old']], ['z', ['gone']], ['e', []]]);
  const p = planLoads({ active: [o('a', 'k', 'taken', 1), o('b', 'k', 'taken', 2), o('c', 'm')], loads, tracks: new Map() });
  assert.deepEqual(p.writes, [{ uid: 'm', ids: ['c'] }, { uid: 'z', ids: [] }]);
});
test('finished orders and orders without a courier are ignored', () => {
  const p = planLoads({ active: [o('a', 'k', 'delivered'), o('b', null), o('c', 'k', 'cancelled')], loads: new Map(), tracks: new Map() });
  assert.deepEqual(p.writes, []);
});
test('flags: over the cap, longer than the rules can check, solo held with others', () => {
  const many = n => Array.from({ length: n }, (_, i) => o('x' + i, 'k', 'taken', i));
  let f = planLoads({ active: many(MAX_ACTIVE + 1), loads: new Map(), tracks: new Map() }).flags.map(x => x.kind);
  assert.deepEqual(f, ['over-cap']);
  f = planLoads({ active: many(RULE_KEPT + 1), loads: new Map(), tracks: new Map() }).flags.map(x => x.kind);
  assert.deepEqual(f, ['over-cap', 'too-long']);
  f = planLoads({ active: [o('s', 'k', 'picked', 0, true), o('t', 'k')], loads: new Map(), tracks: new Map() }).flags.map(x => x.kind);
  assert.deepEqual(f, ['solo-batched']);
});
test('public positions are cleared only for couriers with several orders', () => {
  const tracks = new Map([['a', { token: 'T1', hasPos: true }], ['c', { token: 'T3', hasPos: true }], ['b', { token: 'T2', hasPos: false }]]);
  const p = planLoads({ active: [o('a', 'k'), o('b', 'k'), o('c', 'm')], loads: new Map(), tracks });
  assert.deepEqual(p.clears, [{ orderId: 'a', token: 'T1' }]);
});

// In-memory store with the same transactional reconcile semantics as the Admin adapter.
function memStore(state, { failAt = Infinity, beforeReconcile } = {}) {
  let calls = 0;
  const activeFor = (uid, id) => state.orders.some(x => x.id === id && x.courier === uid && (x.status === 'taken' || x.status === 'picked'));
  return {
    activeOrders: async () => state.orders.filter(x => x.status === 'taken' || x.status === 'picked'),
    loads: async () => new Map(Object.entries(state.loads)),
    track: async id => state.tracks[id] || null,
    reconcile: async (uid, planIds, tokens) => {
      if (beforeReconcile) await beforeReconcile(uid, state);
      if (++calls >= failAt) throw new Error('interrupted');
      const cur = state.loads[uid] || [];
      const keep = [...new Set([...cur, ...planIds])].filter(id => activeFor(uid, id));
      state.loads[uid] = keep;
      if (keep.length > 1) for (const t of Object.values(state.tracks)) if (tokens.includes(t.token)) t.hasPos = false;
      return keep;
    },
    commit: async ops => { for (const op of ops) if (op.kind === 'strict') state.strict = op.value; },
    strict: async () => (state.strict === undefined ? null : state.strict),
  };
}
test('interrupted migration: re-run completes and a further run is a no-op', async () => {
  const state = { orders: Array.from({ length: 9 }, (_, i) => o('o' + i, 'k' + (i % 4), 'taken', i)), loads: {}, tracks: {} };
  await assert.rejects(migrateLoads(memStore(state, { failAt: 2 }), { apply: true }), /interrupted/);
  assert.equal(Object.keys(state.loads).length, 1);
  const r = await migrateLoads(memStore(state), { apply: true });
  assert.equal(r.writes, 3); assert.equal(r.verified, true);
  assert.equal((await migrateLoads(memStore(state), { apply: false })).writes, 0);
});
test('race: an order the client adds to its list during the migration is never dropped', async () => {
  const state = { orders: [o('a', 'k', 'taken', 1)], loads: {}, tracks: { a: { token: 'A', hasPos: true } } };
  let once = false;
  const st = memStore(state, { beforeReconcile: (uid, s) => { if (once) return; once = true;   // client accepts b meanwhile
    s.orders.push(o('b', 'k', 'taken', 2)); s.loads.k = ['a', 'b']; } });
  const r = await migrateLoads(st, { apply: true });   // planned ['a'] before b existed
  assert.deepEqual(state.loads.k, ['a', 'b']);
  assert.equal(state.tracks.a.hasPos, false, 'several orders: public position cleared (verification pass)');
  assert.equal(r.verified, true);
});
test('race: an order finished during the migration is not re-added', async () => {
  const state = { orders: [o('a', 'k', 'taken', 1), o('b', 'k', 'taken', 2)], loads: {}, tracks: {} };
  let once = false;
  const st = memStore(state, { beforeReconcile: (uid, s) => { if (once) return; once = true; s.orders[0].status = 'delivered'; } });
  await migrateLoads(st, { apply: true });
  assert.deepEqual(state.loads.k, ['b']);
});
test('a legacy acceptance after the pre-pass is caught by the final pass after the switch', async () => {
  const state = { orders: [o('a', 'k', 'taken', 1)], loads: {}, tracks: {} };
  const st = memStore(state); const commit = st.commit;
  st.commit = async ops => { state.orders.push(o('late', 'm', 'taken', 9)); return commit(ops); }; // just before the switch
  const r = await setStrict(st, true);
  assert.equal(r.ok, true); assert.equal(state.strict, true);
  assert.deepEqual(state.loads, { k: ['a'], m: ['late'] });
  assert.equal(r.capacityEnforced, true);
});
test('switch: refused only for too-long; over the cap means not enforced; rollback always allowed', async () => {
  const state = { orders: [o('a', 'k')], loads: {}, tracks: {} };
  const r = await setStrict(memStore(state), true);
  assert.equal(r.ok, true); assert.equal(state.strict, true); assert.deepEqual(state.loads.k, ['a']); assert.equal(r.capacityEnforced, true);
  assert.equal((await setStrict(memStore(state), false)).ok, true); assert.equal(state.strict, false);
  const many = n => Array.from({ length: n }, (_, i) => o('x' + i, 'k', 'taken', i));
  const long = { orders: many(RULE_KEPT + 1), loads: {}, tracks: {} };
  const t = await setStrict(memStore(long), true);
  assert.equal(t.ok, false); assert.equal(t.reason, 'too-long'); assert.equal(long.strict, undefined); assert.deepEqual(long.loads, {});
  const over = { orders: many(MAX_ACTIVE + 1), loads: {}, tracks: {} };
  const v = await setStrict(memStore(over), true);
  assert.equal(v.ok, true); assert.equal(v.capacityEnforced, false);
});
test('planner: approved 10-minute safety margin is the default', () => {
  assert.equal(DEFAULTS.bufferMin, 10);
  const [p, d] = stopsOf({ id: 'q', pickup: { lat: 32, lng: 34.8 }, drop: { lat: 32.01, lng: 34.8 }, readyAt: 0 });
  assert.equal(d.due, (DEFAULTS.windowMin - 10) * 60000);
  assert.ok(p);
});
