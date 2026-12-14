// Security tests: no cross-customer location leakage when a courier holds several orders (emulator).
// Run: firebase emulators:exec --only firestore --project demo-dakka "node --no-warnings tests/tracking-privacy-rules.cjs"
// Covers: malicious/legacy clients, forged active-order lists and rollout switch, forged "next stop" fields,
// stale position snapshots (incl. an already-open listener), simultaneous active orders, migration over-cap.
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, getDocFromServer, setDoc, updateDoc, writeBatch, runTransaction, onSnapshot } = require('firebase/firestore');
const { readFileSync } = require('node:fs');

const PROJECT = process.env.DAKKA_TEST_PROJECT || 'demo-dakka';
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const T = await import('../public/tracking.js');
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
  let n = 0;
  const ok = async (p, label) => { try { await assertSucceeds(p); n++; } catch (e) { console.error('EXPECTED ALLOW:', label, e.message.slice(0, 200)); throw e; } };
  const no = async (p, label) => { try { await assertFails(p); n++; } catch (e) { console.error('EXPECTED DENY:', label); throw e; } };
  const is = (cond, label) => { if (!cond) { console.error('CHECK FAILED:', label); throw new Error(label); } n++; };
  const admin = fn => env.withSecurityRulesDisabled(c => fn(c.firestore()));
  const now = () => Date.now();
  const tok = {};
  try {
    await env.clearFirestore();
    const base = { rest: 'R', from: '', to: '', time: '12:00', day: '2026-12-14', price: 30, cash: 0, notes: '', byName: 'R', createdAt: now(), fromGeo: { lat: 32.08, lng: 34.78 }, toGeo: null, km: 4, privacyVersion: 2 };
    await admin(async db => {
      for (const [u, role] of [['r1', 'rest'], ['r2', 'rest'], ['c', 'drv'], ['c2', 'drv'], ['c3', 'drv'], ['c4', 'drv']]) await setDoc(doc(db, 'users', u), { name: u, phone: '', adult: true, role });
      const mk = async (id, by, status, courier) => {
        await setDoc(doc(db, 'orders', id), { ...base, by, status, courier, ...(courier ? { courierName: courier, takenAt: now() } : {}), ...(status === 'picked' ? { pickedAt: now() } : {}) });
        await setDoc(doc(db, 'orders', id, 'private', 'contact'), { phone: '050', courierPhone: '', from: 'x', to: 'y', notes: '', fromGeo: null, toGeo: null });
      };
      await mk('A', 'r1', 'picked', 'c'); await mk('B', 'r2', 'open', null); await mk('E', 'r1', 'open', null); await mk('F', 'r2', 'open', null);
      await mk('D', 'r2', 'picked', 'c2'); await mk('G', 'r1', 'open', null);
      for (let i = 1; i <= 4; i++) await mk('m' + i, 'r1', 'taken', 'c3');
      for (const x of ['b1', 'b2', 'b3']) await mk(x, 'r2', 'open', null);
      for (const id of ['A', 'B', 'D']) {           // live tracking links (created by the owners)
        const t = tok[id] = T.newToken(), by = id === 'A' ? 'r1' : 'r2', exp = now() + 6 * 3600e3;
        await setDoc(doc(db, 'trackKeys', t), { orderId: id, by, revoked: false, createdAt: now() });
        await setDoc(doc(db, 'tracks', t), { status: id === 'B' ? 'waiting' : 'onway', pos: null, posAt: null, expiresAt: exp });
        await setDoc(doc(db, 'orders', id, 'private', 'track'), { token: t, expiresAt: exp });
      }
      await setDoc(doc(db, 'config', 'rollout'), { loadsStrict: false });
    });
    const ctx = u => env.authenticatedContext(u, { email_verified: true }).firestore();
    const c = ctx('c'), c2 = ctx('c2'), c3 = ctx('c3'), c4 = ctx('c4'), anon = env.unauthenticatedContext().firestore();
    const P = { lat: 32.084, lng: 34.782 };                     // on the 0.002° grid
    let posAt = now() - 30000;
    const pos = (db, id, extra = {}) => updateDoc(doc(db, 'tracks', tok[id]), { status: 'onway', pos: P, posAt: (posAt += 26000) > now() + 50000 ? (posAt = now()) : posAt, ...extra });
    const live = (db, id) => setDoc(doc(db, 'orders', id, 'live', 'pos'), { lat: 32.08, lng: 34.78, at: now() });
    const setStrict = v => admin(db => setDoc(doc(db, 'config', 'rollout'), { loadsStrict: v }));
    // client-like acceptance: order + contact (+ list) (+ clear the single previous order's position)
    const take = (db, u, ids, { list = undefined, clear = [] } = {}) => runTransaction(db, async t => {
      for (const id of ids) { const s = await t.get(doc(db, 'orders', id)); if (s.data().status !== 'open') throw new Error('not-open'); }
      for (const id of ids) { t.update(doc(db, 'orders', id), { status: 'taken', courier: u, courierName: u, takenAt: now() }); t.update(doc(db, 'orders', id, 'private', 'contact'), { courierPhone: '050' }); }
      if (list) t.set(doc(db, 'loads', u), { ids: list });
      for (const x of clear) t.update(doc(db, 'tracks', tok[x]), { status: 'onway', pos: null, posAt: null });
    });
    const readTrack = async id => { let v; await admin(async db => { v = (await getDoc(doc(db, 'tracks', tok[id]))).data(); }); return v; };

    // ---------------- transitional phase (switch off): no public position at all ----------------
    await no(pos(c, 'A'), 'transitional: courier without a list publishes a public position');
    await ok(updateDoc(doc(c, 'tracks', tok.A), { status: 'onway', pos: null, posAt: null }), 'transitional: status-only mirror still works');
    await ok(setDoc(doc(c, 'loads', 'c'), { ids: ['A'] }), 'courier creates its list with its one active order');
    await no(pos(c, 'A'), 'transitional: even a single-order courier cannot publish (list not provably complete)');
    await ok(live(c, 'A'), 'transitional: private live position for the single order');
    await ok(live(c2, 'D'), 'transitional: legacy courier without a list keeps the private live position (documented residual)');
    await ok(take(c2, 'c2', ['E']), 'transitional: legacy acceptance without a list (old client) still works');
    await no(take(c, 'c', ['G']), 'courier who has a list cannot accept outside it (old client tab)');

    // ---------------- rollout switch on ----------------
    await setStrict(true);
    await ok(pos(c, 'A'), 'strict: exactly one active order → position allowed');
    const listener = []; const unsub = onSnapshot(doc(anon, 'tracks', tok.A), s => listener.push(s.data()), () => {});
    await wait(800); is(listener.length && listener[listener.length - 1].pos, 'visitor of A sees the position');
    await no(take(c, 'c', ['B'], { list: ['A', 'B'] }), 'strict: second order without removing A\'s public position (stale snapshot)');
    await ok(take(c, 'c', ['B'], { list: ['A', 'B'], clear: ['A'] }), 'strict: second order + A\'s position cleared in the same transaction');
    await wait(800); is(listener[listener.length - 1].pos === null, 'already-open listener of A receives the cleared position');
    unsub();
    is((await readTrack('A')).pos === null, 'raw document of A has no position');
    await no(pos(c, 'A'), 'two active orders → no position for A');
    await ok(updateDoc(doc(c, 'orders', 'B'), { status: 'picked', pickedAt: now() }), 'courier picks up B (normal workflow unchanged)');
    await no(pos(c, 'B'), 'two picked orders → no position for B');
    await no(live(c, 'A'), 'two active orders → no private live position for A');
    await no(live(c, 'B'), 'two active orders → no private live position for B');
    // forged state
    await no(setDoc(doc(c, 'loads', 'c'), { ids: ['A'] }), 'forged list: drop active order B to look single');
    await no(setDoc(doc(c, 'loads', 'c'), { ids: ['B'] }), 'forged list: drop active order A to look single');
    await no(setDoc(doc(c, 'loads', 'c'), { ids: ['A', 'B'], next: 'A' }), 'forged "next stop" field in the list');
    await no(setDoc(doc(c, 'loads', 'c'), { ids: ['A', 'B', 'D'] }), 'forged list with another courier\'s order');
    await no(setDoc(doc(c, 'loads', 'c2'), { ids: ['D'] }), 'write another courier\'s list');
    await no(getDoc(doc(c, 'loads', 'c2')), 'read another courier\'s list');
    await no(getDoc(doc(anon, 'loads', 'c')), 'visitor reads a courier list');
    await no(pos(c, 'A', { nextStop: 'A' }), 'position with a forged "next stop" field');
    await no(setDoc(doc(c, 'config', 'rollout'), { loadsStrict: false }), 'courier turns the rollout switch off');
    await no(getDoc(doc(c, 'config', 'rollout')), 'courier reads the rollout switch');
    await no(take(c2, 'c2', ['F']), 'strict: legacy acceptance without a list is refused');
    await no(live(c2, 'D'), 'strict: legacy courier without a list gets no live position');
    await no(pos(c2, 'D'), 'strict: legacy courier without a list gets no public position');
    // back to one order
    await admin(db => updateDoc(doc(db, 'orders', 'A'), { status: 'delivered', deliveredAt: now() }));
    await ok(setDoc(doc(c, 'loads', 'c'), { ids: ['B'] }), 'prune the delivered order');
    await ok(pos(c, 'B'), 'single again → position for B allowed');
    await ok(live(c, 'B'), 'single again → private live position for B allowed');
    is((await readTrack('A')).pos === null, 'A (delivered) still shows no position');
    // migrated courier above the cap (admin-written list of 4)
    await admin(db => setDoc(doc(db, 'loads', 'c3'), { ids: ['m1', 'm2', 'm3', 'm4'] }));
    await no(setDoc(doc(c3, 'loads', 'c3'), { ids: ['m1', 'm2', 'm3'] }), 'over-cap list: drop an order that is still active');
    await no(take(c3, 'c3', ['F'], { list: ['m1', 'm2', 'm3', 'm4', 'F'] }), 'over-cap list: add an order');
    await admin(db => updateDoc(doc(db, 'orders', 'm4'), { status: 'delivered' }));
    await ok(setDoc(doc(c3, 'loads', 'c3'), { ids: ['m1', 'm2', 'm3'] }), 'over-cap list shrinks after a delivery');
    // simultaneous acceptance of the same order by two couriers, both with lists
    await admin(db => setDoc(doc(db, 'loads', 'c4'), { ids: [] }));
    await admin(db => setDoc(doc(db, 'loads', 'c2'), { ids: ['D', 'E'] }));
    const race = await Promise.allSettled([take(c4, 'c4', ['b1', 'b2'], { list: ['b1', 'b2'] }), take(c2, 'c2', ['b2'], { list: ['D', 'E', 'b2'] })]);
    is(race.filter(r => r.status === 'fulfilled').length === 1, 'race on b2: exactly one acceptance wins');
    await ok(take(c4, 'c4', ['b3'], { list: race[0].status === 'fulfilled' ? ['b1', 'b2', 'b3'] : ['b3'] }), 'batch acceptance up to 3 with the list');
    console.log(`tracking-privacy-rules.cjs: ${n} checks passed`);
  } finally { await env.cleanup(); }
})().catch(e => { console.error(e); process.exit(1); });
