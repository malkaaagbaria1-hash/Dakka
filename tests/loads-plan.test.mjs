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

function memStore(state, { failAt = Infinity } = {}) {
  let commits = 0;
  return {
    commits: () => commits,
    activeOrders: async () => state.orders.filter(x => x.status === 'taken' || x.status === 'picked'),
    loads: async () => new Map(Object.entries(state.loads)),
    track: async id => state.tracks[id] || null,
    commit: async ops => { if (++commits >= failAt) throw new Error('interrupted');
      for (const op of ops) { if (op.kind === 'load') state.loads[op.uid] = op.ids; else if (op.kind === 'clear') { for (const t of Object.values(state.tracks)) if (t.token === op.token) t.hasPos = false; } else state.strict = op.value; } },
    strict: async () => (state.strict === undefined ? null : state.strict),
  };
}
test('interrupted migration: re-run completes and a third run is a no-op', async () => {
  const state = { orders: Array.from({ length: 9 }, (_, i) => o('o' + i, 'k' + (i % 4), 'taken', i)), loads: {}, tracks: {} };
  await assert.rejects(migrateLoads(memStore(state, { failAt: 2 }), { apply: true, batchOps: 1 }), /interrupted/);
  assert.equal(Object.keys(state.loads).length, 1);
  const r = await migrateLoads(memStore(state), { apply: true, batchOps: 1 });
  assert.equal(r.writes, 3);
  assert.equal((await migrateLoads(memStore(state), { apply: false })).writes, 0);
});
test('a courier\'s list and its position clearing are never split across batches', async () => {
  const state = { orders: [o('a', 'k'), o('b', 'k'), o('c', 'm'), o('d', 'm')], loads: {}, tracks: { a: { token: 'A', hasPos: true }, c: { token: 'C', hasPos: true } } };
  const sizes = []; const st = memStore(state); const commit = st.commit; st.commit = ops => { sizes.push(ops.map(x => x.kind).join()); return commit(ops); };
  await migrateLoads(st, { apply: true, batchOps: 1 });
  assert.deepEqual(sizes, ['load,clear', 'load,clear']);
});
test('switch: refused while pending or too long, allowed after a clean run, rollback always allowed', async () => {
  const state = { orders: [o('a', 'k')], loads: {}, tracks: {} };
  assert.equal((await setStrict(memStore(state), true)).ok, false);
  assert.equal(state.strict, undefined);
  await migrateLoads(memStore(state), { apply: true });
  assert.equal((await setStrict(memStore(state), true)).ok, true);
  assert.equal(state.strict, true);
  assert.equal((await setStrict(memStore(state), false)).ok, true);
  assert.equal(state.strict, false);
  const long = { orders: Array.from({ length: RULE_KEPT + 1 }, (_, i) => o('x' + i, 'k', 'taken', i)), loads: {}, tracks: {} };
  await migrateLoads(memStore(long), { apply: true });
  const r = await setStrict(memStore(long), true);
  assert.equal(r.ok, false); assert.equal(long.strict, undefined);
});
test('planner: approved 10-minute safety margin is the default', () => {
  assert.equal(DEFAULTS.bufferMin, 10);
  const [p, d] = stopsOf({ id: 'q', pickup: { lat: 32, lng: 34.8 }, drop: { lat: 32.01, lng: 34.8 }, readyAt: 0 });
  assert.equal(d.due, (DEFAULTS.windowMin - 10) * 60000);
  assert.ok(p);
});
