// Local demo data for all five features. EMULATOR ONLY: talks to 127.0.0.1 (auth 9099, firestore 8080), project demo-dakka.
// Synthetic accounts and orders only (no real people, addresses or phone numbers).
//
//   firebase emulators:start --only hosting,auth,firestore --project demo-dakka     (terminal 1)
//   node tools/demo-seed.mjs                                                         (terminal 2, once per emulator start)
//
// Accounts (password Demo1234!): sender1@demo.test, sender2@demo.test (senders), courier1@demo.test, courier2@demo.test.
import { createRequire } from 'node:module';
import { orderGeohash } from '../public/geo.js';
const require = createRequire(import.meta.url);
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { doc, setDoc } = require('firebase/firestore');

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1', PASS = 'Demo1234!', PROJECT = 'demo-dakka';
const post = async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify(b) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error && j.error.message || 'auth emulator error'); return j; };

try { await fetch('http://127.0.0.1:9099/'); } catch { console.error('Auth emulator not running on 127.0.0.1:9099. Start the emulators first.'); process.exit(2); }

const users = {};
for (const [email, name, role] of [['sender1@demo.test', 'Demo Kitchen', 'rest'], ['sender2@demo.test', 'Demo Bakery', 'rest'],
  ['courier1@demo.test', 'Courier One', 'drv'], ['courier2@demo.test', 'Courier Two', 'drv']]) {
  let r;
  try { r = await post(`${AUTH}/accounts:signUp?key=demo-key`, { email, password: PASS, returnSecureToken: true }); }
  catch (e) { if (/EMAIL_EXISTS/.test(e.message)) { console.error('Already seeded: restart the emulators for a clean demo.'); process.exit(3); } throw e; }
  await post(`${AUTH}/projects/${PROJECT}/accounts:update`, { localId: r.localId, emailVerified: true });
  users[email] = { uid: r.localId, name, role };
}
const U = e => users[e].uid;
const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
const now = new Date(), day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const hm = m => { const d = new Date(Date.now() + m * 60000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const round = p => ({ lat: Math.round(p.lat * 100) / 100, lng: Math.round(p.lng * 100) / 100 });

await env.withSecurityRulesDisabled(async c => {
  const db = c.firestore();
  for (const u of Object.values(users)) await setDoc(doc(db, 'users', u.uid), { name: u.name, phone: '0500000000', adult: true, role: u.role, createdAt: Date.now() });
  await setDoc(doc(db, 'config', 'rollout'), { loadsStrict: true });   // post-rollout state (lists enforced)
  const order = async (id, by, { from, to, price, inMin, km, status = 'open', courier = null, solo = false, ageMin = 5 }) => {
    const pub = round(from);
    await setDoc(doc(db, 'orders', id), { rest: users[by].name, from: '', to: '', time: hm(inMin), day, price, cash: 0, notes: '', status, by: U(by), byName: users[by].name,
      courier: courier ? U(courier) : null, ...(courier ? { courierName: users[courier].name, takenAt: Date.now() - 60000 } : {}), ...(status === 'picked' ? { pickedAt: Date.now() } : {}),
      createdAt: Date.now() - ageMin * 60000, fromGeo: pub, toGeo: null, km, privacyVersion: 2, geohash: orderGeohash(pub), ...(solo ? { solo: true } : {}) });
    await setDoc(doc(db, 'orders', id, 'private', 'contact'), { phone: '0500000000', courierPhone: courier ? '0500000001' : '', from: `Demo pickup ${id}`, to: `Demo drop-off ${id}`, notes: '',
      fromGeo: from, toGeo: to });
    await setDoc(doc(db, 'orders', id, 'secret', 'code'), { code: '1234' });
  };
  const P = (dx, dy) => ({ lat: +(32.08 + dy * 0.009).toFixed(5), lng: +(34.78 + dx * 0.0106).toFixed(5) }); // ~1 km grid
  // open orders: near / far / cheap / urgent / old, one direct-delivery-only, one outside 15 km
  await order('D1', 'sender1@demo.test', { from: P(0, 1), to: P(2, 3), price: 25, inMin: 30, km: 4 });
  await order('D2', 'sender1@demo.test', { from: P(3, 0), to: P(6, 2), price: 45, inMin: 15, km: 5 });
  await order('D3', 'sender2@demo.test', { from: P(-2, 4), to: P(-1, 8), price: 30, inMin: 90, km: 6, ageMin: 40 });
  await order('D4', 'sender2@demo.test', { from: P(1, -2), to: P(1, 0), price: 20, inMin: 45, km: 3, solo: true });
  await order('D5', 'sender1@demo.test', { from: P(30, 20), to: P(32, 22), price: 70, inMin: 60, km: 4 });   // ~37 km away
  // courier2 already carries two accepted orders: the route card (M3) shows only for accepted orders
  await order('R1', 'sender1@demo.test', { from: P(0, 0), to: P(4, 4), price: 35, inMin: 20, km: 7, status: 'taken', courier: 'courier2@demo.test' });
  await order('R2', 'sender2@demo.test', { from: P(1, 1), to: P(3, 6), price: 40, inMin: 30, km: 7, status: 'picked', courier: 'courier2@demo.test' });
  await setDoc(doc(db, 'loads', U('courier2@demo.test')), { ids: ['R1', 'R2'] });
});
await env.cleanup();
console.log('Demo data ready: 4 accounts (password Demo1234!), 5 open orders, courier2 carries 2 orders. Open http://127.0.0.1:5000');
