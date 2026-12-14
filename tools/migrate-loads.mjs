// Admin CLI for the active-order lists and the rollout switch (Firebase Admin SDK; works on Spark from a trusted machine).
//
//   node tools/migrate-loads.mjs                     dry run: counts and flags only, writes nothing
//   node tools/migrate-loads.mjs --apply             write the lists (idempotent; re-run after any failure)
//   node tools/migrate-loads.mjs --strict on         pre-pass, switch ON, final pass + verify (refused for too-long lists)
//   exit codes: 0 ok · 1 error (re-run) · 2 refused target · 3 switch refused · 4 not verified / over cap (re-run, inspect flags)
//   node tools/migrate-loads.mjs --strict off        rollback
//
// Safety: refuses to run unless FIRESTORE_EMULATOR_HOST is set, or --project <id> --confirm-project <same id> is given.
// Output contains counts and shortened courier ids only (no names, addresses or phone numbers).
// Requires firebase-admin: `npm ci --prefix functions` (already a dependency there).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { migrateLoads, setStrict } from './loads-migration.mjs';
import { adminStore } from './loads-admin-store.mjs';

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

const store = adminStore(db), short = u => String(u).slice(0, 6);
const brief = m => m && { ...m, plan: undefined, flags: undefined };   // nested reports: counts only (flags shown once, shortened)
const show = r => console.log(JSON.stringify({ ...r, plan: undefined, prePass: brief(r.prePass), migration: brief(r.migration),
  flags: (r.flags || []).map(f => ({ ...f, uid: short(f.uid) })) }, null, 1));
try {
  const s = arg('--strict');
  if (s === 'on' || s === 'off') { const r = await setStrict(store, s === 'on'); show(r); process.exit(!r.ok ? 3 : r.strict && !r.capacityEnforced ? 4 : 0); }
  const r = await migrateLoads(store, { apply: has('--apply'), onCourier: n => console.log('couriers reconciled:', n) });
  show(r);
  if (has('--apply') && !r.verified) process.exit(4);
} catch (e) { console.error('migration failed (safe to re-run):', e && e.message); process.exit(1); }
