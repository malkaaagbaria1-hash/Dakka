// Active-order lists (loads/{courierUid}) migration and rollout switch: SDK-independent core.
// The store adapter is supplied by the caller (Admin SDK in tools/migrate-loads.mjs, the emulator test client in tests).
//
// store = {
//   activeOrders(): [{ id, courier, status, takenAt, solo }]   // status in taken|picked
//   loads(): Map<uid, string[]>                                 // every existing list
//   track(orderId): { token, hasPos } | null                    // public tracking doc with a live position?
//   reconcile(uid, planIds, clearTokens): string[]              // ONE TRANSACTION per courier: re-read the list, keep
//        every entry still active for this courier (re-read each order), add planIds still active, write it, and clear
//        the given public positions if the courier then holds several orders. Never a blind overwrite.
//   commit(ops): void                                           // ops = [{ kind: 'strict', value }]
//   strict(): boolean | null                                    // current switch (null = no config document)
// }
//
// Why transactions: a client can add an order to its list while the migration runs. A blind write of a list planned a
// moment earlier would drop that order, and an incomplete single-entry list would allow a position (privacy bypass).
// Why pre-pass -> switch -> final pass: the pre-pass gives every courier with active orders a complete list while the
// switch is off (from then on that courier can only accept through the list: rules, take path). After the switch no
// acceptance can bypass the lists, so the final pass catches any legacy acceptance made between the two passes and
// verifies. Remaining window (documented, detected): a courier who accepted via the legacy path in that short gap and runs
// a modified client could self-create a list omitting that order before the final pass; the final pass then keeps both
// and reports an over-cap flag. Rules cannot query, so this cannot be prevented by rules alone.
export const MAX_ACTIVE = 3;   // client and rules cap
export const RULE_KEPT = 5;    // the rules check the first 5 old entries for dropped active orders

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

/**
 * Reads the store, plans, and (with apply) reconciles each courier in its own transaction, then re-plans to verify
 * (up to `passes` times). Idempotent; re-running after a failure is safe. `verified` = a final dry run found nothing.
 */
export async function migrateLoads(store, { apply = false, onCourier, passes = 3 } = {}) {
  const once = async () => {
    const active = await store.activeOrders();
    const loads = await store.loads();
    const count = new Map(); for (const o of active) count.set(o.courier, (count.get(o.courier) || 0) + 1);
    const tracks = new Map();
    for (const o of active) if (count.get(o.courier) > 1) { const t = await store.track(o.id); if (t) tracks.set(o.id, t); } // only couriers with several orders
    return { active, count, plan: planLoads({ active, loads, tracks }) };
  };
  let { active, count, plan } = await once();
  const report = { couriers: count.size, activeOrders: active.length, writes: plan.writes.length, clears: plan.clears.length, flags: plan.flags, applied: 0, passes: 0 };
  if (!apply) return { ...report, plan };
  for (let pass = 0; pass < passes && (plan.writes.length || plan.clears.length); pass++) {
    report.passes++;
    const uids = new Set([...plan.writes.map(w => w.uid), ...plan.clears.map(c => active.find(o => o.id === c.orderId).courier)]);
    for (const uid of uids) {
      const w = plan.writes.find(x => x.uid === uid);
      const ids = w ? w.ids : active.filter(o => o.courier === uid).map(o => o.id);
      const tokens = plan.clears.filter(c => active.find(o => o.id === c.orderId).courier === uid).map(c => c.token);
      await store.reconcile(uid, ids, tokens);
      report.applied++; if (onCourier) onCourier(report.applied);
    }
    ({ active, count, plan } = await once());
  }
  report.verified = !plan.writes.length && !plan.clears.length;
  report.remaining = { writes: plan.writes.length, clears: plan.clears.length };
  report.flags = plan.flags;
  return { ...report, plan };
}

/**
 * Rollout switch. On: refused while a courier holds more orders than the rules can check (too-long); otherwise
 * pre-pass (switch off) -> switch on -> final pass with verification. capacityEnforced only when the final pass is
 * verified and no courier is over the cap. Off: always allowed (rollback).
 */
export async function setStrict(store, on, opts = {}) {
  if (!on) { await store.commit([{ kind: 'strict', value: false }]); return { ok: true, strict: false }; }
  const dry = await migrateLoads(store, { apply: false });
  if (dry.flags.some(f => f.kind === 'too-long')) return { ok: false, strict: await store.strict(), reason: 'too-long', flags: dry.flags };
  const pre = await migrateLoads(store, { apply: true, ...opts });           // switch still off
  if (pre.flags.some(f => f.kind === 'too-long')) return { ok: false, strict: await store.strict(), reason: 'too-long', flags: pre.flags };
  await store.commit([{ kind: 'strict', value: true }]);
  const mig = await migrateLoads(store, { apply: true, ...opts });           // final pass + verification
  const overCap = mig.flags.some(f => f.kind === 'over-cap');
  return { ok: true, strict: true, prePass: { ...pre, plan: undefined }, migration: { ...mig, plan: undefined }, flags: mig.flags,
    capacityEnforced: mig.verified === true && !overCap };
}
