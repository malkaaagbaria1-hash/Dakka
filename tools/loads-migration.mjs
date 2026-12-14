// Active-order lists (loads/{courierUid}) migration and rollout switch: SDK-independent core.
// The store adapter is supplied by the caller (Admin SDK in tools/migrate-loads.mjs, the emulator test client in tests).
//
// store = {
//   activeOrders(): [{ id, courier, status, takenAt, solo }]   // status in taken|picked
//   loads(): Map<uid, string[]>                                 // every existing list
//   track(orderId): { token, hasPos } | null                    // public tracking doc with a live position?
//   commit(ops): void                                           // one atomic batch; ops = [{ kind: 'load', uid, ids } | { kind: 'clear', token } | { kind: 'strict', value }]
//   strict(): boolean | null                                    // current switch (null = no config document)
// }
export const MAX_ACTIVE = 3;   // client and rules cap
export const RULE_KEPT = 5;    // the rules check the first 5 old entries for dropped active orders
const BATCH_OPS = 400;         // < 500 writes per batch

const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));

/** Pure: what the lists must be, from the source of truth (the orders). */
export function planLoads({ active, loads, tracks }) {
  const by = new Map();
  for (const o of active) {
    if (!o.courier || (o.status !== 'taken' && o.status !== 'picked')) continue;
    if (!by.has(o.courier)) by.set(o.courier, []);
    by.get(o.courier).push(o);
  }
  const writes = [], clears = [], flags = [];
  for (const [uid, list] of by) {
    list.sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0) || (a.id < b.id ? -1 : 1));
    const ids = list.map(o => o.id), cur = loads.get(uid);
    if (!cur || !same(cur, ids)) writes.push({ uid, ids });
    if (ids.length > MAX_ACTIVE) flags.push({ uid, kind: 'over-cap', n: ids.length });
    if (ids.length > RULE_KEPT) flags.push({ uid, kind: 'too-long', n: ids.length });
    if (ids.length > 1 && list.some(o => o.solo === true)) flags.push({ uid, kind: 'solo-batched', n: ids.length });
    if (ids.length > 1) for (const id of ids) { const t = tracks.get(id); if (t && t.hasPos) clears.push({ orderId: id, token: t.token }); }
  }
  for (const [uid, cur] of loads) if (!by.has(uid) && cur.length) writes.push({ uid, ids: [] }); // no active order left
  return { writes, clears, flags };
}

/** Reads the store, plans, and (with apply) writes in idempotent batches. Re-running after a failure is safe. */
export async function migrateLoads(store, { apply = false, onBatch, batchOps = BATCH_OPS } = {}) {
  const active = await store.activeOrders();
  const loads = await store.loads();
  const multi = new Set();
  const count = new Map(); for (const o of active) count.set(o.courier, (count.get(o.courier) || 0) + 1);
  for (const o of active) if (count.get(o.courier) > 1) multi.add(o.id);
  const tracks = new Map();
  for (const id of multi) { const t = await store.track(id); if (t) tracks.set(id, t); } // only couriers with several orders
  const plan = planLoads({ active, loads, tracks });
  const report = { couriers: count.size, activeOrders: active.length, writes: plan.writes.length, clears: plan.clears.length, flags: plan.flags, applied: 0 };
  if (!apply) return { ...report, plan };
  // a courier's list and the clearing of its positions always go in the same batch
  const clearsBy = new Map(); for (const c of plan.clears) { const uid = active.find(o => o.id === c.orderId).courier; (clearsBy.get(uid) || clearsBy.set(uid, []).get(uid)).push(c); }
  const units = plan.writes.map(w => [{ kind: 'load', uid: w.uid, ids: w.ids }, ...(clearsBy.get(w.uid) || []).map(c => ({ kind: 'clear', token: c.token }))]);
  for (const [uid, cs] of clearsBy) if (!plan.writes.some(w => w.uid === uid)) units.push(cs.map(c => ({ kind: 'clear', token: c.token })));
  let batch = [];
  for (const u of units) {
    if (batch.length && batch.length + u.length > batchOps) { await store.commit(batch); report.applied += batch.length; if (onBatch) onBatch(report.applied); batch = []; }
    batch.push(...u);
  }
  if (batch.length) { await store.commit(batch); report.applied += batch.length; if (onBatch) onBatch(report.applied); }
  return { ...report, plan };
}

/**
 * Rollout switch. Turning it on requires a clean dry run (every list complete, no stale public position, no list the
 * rules cannot fully check). Run migrateLoads(apply) once more after turning it on: acceptances by old clients between
 * the dry run and the switch are then reconciled, and none can happen after it.
 */
export async function setStrict(store, on) {
  if (!on) { await store.commit([{ kind: 'strict', value: false }]); return { ok: true, strict: false }; }
  const dry = await migrateLoads(store, { apply: false });
  const blocking = dry.writes + dry.clears + dry.flags.filter(f => f.kind === 'too-long').length;
  if (blocking) return { ok: false, strict: await store.strict(), reason: 'migration-pending', ...dry, plan: undefined };
  await store.commit([{ kind: 'strict', value: true }]);
  return { ok: true, strict: true, flags: dry.flags };
}
