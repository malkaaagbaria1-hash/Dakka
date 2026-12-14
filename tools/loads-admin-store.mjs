// Admin SDK store adapter for tools/loads-migration.mjs (interface documented there). Separate module so it can be
// tested against the emulator without running the CLI.
export function adminStore(db) {
  return {
    async activeOrders() {
      const s = await db.collection('orders').where('status', 'in', ['taken', 'picked']).get();
      return s.docs.map(d => ({ id: d.id, courier: d.get('courier'), status: d.get('status'), takenAt: d.get('takenAt') || 0, solo: d.get('solo') === true }));
    },
    async loads() { const s = await db.collection('loads').get(); return new Map(s.docs.map(d => [d.id, Array.isArray(d.get('ids')) ? d.get('ids') : []])); },
    async track(orderId) {
      const p = await db.doc(`orders/${orderId}/private/track`).get(); const token = p.exists ? p.get('token') : null; if (!token) return null;
      const t = await db.doc(`tracks/${token}`).get();
      return { token, hasPos: t.exists && t.get('pos') != null && t.get('status') !== 'ended' };
    },
    // One transaction per courier: never overwrites an order a client added meanwhile (the transaction retries).
    reconcile(uid, planIds, tokens) {
      return db.runTransaction(async t => {
        const ref = db.doc(`loads/${uid}`), l = await t.get(ref);
        const cur = l.exists && Array.isArray(l.get('ids')) ? l.get('ids').filter(x => typeof x === 'string') : [];
        const cand = [...new Set([...cur, ...planIds])];
        const snaps = cand.length ? await t.getAll(...cand.map(id => db.doc(`orders/${id}`))) : [];
        const keep = cand.filter((id, i) => snaps[i].exists && snaps[i].get('courier') === uid && ['taken', 'picked'].includes(snaps[i].get('status')));
        const trs = keep.length > 1 && tokens.length ? await t.getAll(...tokens.map(k => db.doc(`tracks/${k}`))) : [];
        t.set(ref, { ids: keep });
        for (const d of trs) if (d.exists && d.get('pos') != null) t.update(d.ref, { pos: null, posAt: null });
        return keep;
      });
    },
    async commit(ops) {
      const b = db.batch();
      for (const o of ops) if (o.kind === 'strict') b.set(db.doc('config/rollout'), { loadsStrict: o.value }, { merge: true });
      await b.commit();
    },
    async strict() { const c = await db.doc('config/rollout').get(); return c.exists ? c.get('loadsStrict') === true : null; },
  };
}
