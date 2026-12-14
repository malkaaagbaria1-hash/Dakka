// Admin CLI for the active-order lists and the rollout switch (Firebase Admin SDK; works on Spark from a trusted machine).
//
//   node tools/migrate-loads.mjs                     dry run: counts and flags only, writes nothing
//   node tools/migrate-loads.mjs --apply             write the lists (idempotent; re-run after any failure)
//   node tools/migrate-loads.mjs --strict on|off     rollout switch (on refuses unless the dry run is clean)
//
// Safety: refuses to run unless FIRESTORE_EMULATOR_HOST is set, or --project <id> --confirm-project <same id> is given.
// Output contains counts and shortened courier ids only (no names, addresses or phone numbers).
// Requires firebase-admin: `npm ci --prefix functions` (already a dependency there).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { migrateLoads, setStrict } from './loads-migration.mjs';

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const has = k => process.argv.includes(k);
const emu = process.env.FIRESTORE_EMULATOR_HOST;
const project = arg('--project') || process.env.GCLOUD_PROJECT || (emu ? 'demo-dakka' : undefined);
if (!emu && (!project || arg('--confirm-project') !== project)) {
  console.error('Refusing: not an emulator. Pass --project <id> --confirm-project <id> to run against a real project.'); process.exit(2);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const admin = require(require.resolve('firebase-admin', { paths: [path.join(here, '..', 'functions'), process.cwd()] }));
admin.initializeApp({ projectId: project });
const db = admin.firestore();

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
    async commit(ops) {
      const b = db.batch();
      for (const o of ops) {
        if (o.kind === 'load') b.set(db.doc(`loads/${o.uid}`), { ids: o.ids });
        else if (o.kind === 'clear') b.update(db.doc(`tracks/${o.token}`), { pos: null, posAt: null });
        else if (o.kind === 'strict') b.set(db.doc('config/rollout'), { loadsStrict: o.value }, { merge: true });
      }
      await b.commit();
    },
    async strict() { const c = await db.doc('config/rollout').get(); return c.exists ? c.get('loadsStrict') === true : null; },
  };
}

const store = adminStore(db), short = u => String(u).slice(0, 6);
const show = r => console.log(JSON.stringify({ ...r, plan: undefined, flags: (r.flags || []).map(f => ({ ...f, uid: short(f.uid) })) }, null, 1));
try {
  const s = arg('--strict');
  if (s === 'on' || s === 'off') { const r = await setStrict(store, s === 'on'); show(r); process.exit(r.ok ? 0 : 3); }
  const r = await migrateLoads(store, { apply: has('--apply'), onBatch: n => console.log('committed ops:', n) });
  show(r);
} catch (e) { console.error('migration failed (safe to re-run):', e && e.message); process.exit(1); }
