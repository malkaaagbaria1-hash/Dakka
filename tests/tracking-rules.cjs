// Security tests for the Live Tracking Link (emulator). Run: npm run test:rules
// Covers creation, ownership, public read by exact token, enumeration, courier state/position
// rules (grid, throttle, picked-only), atomic rotation/revocation, expiry, delivered and cancelled orders, and
// already-open listeners (including a client that ignores its local expiry timer).
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, collection, getDoc, getDocFromServer, getDocs, setDoc, updateDoc, writeBatch, onSnapshot, query, limit } = require('firebase/firestore');
const { readFileSync } = require('node:fs');

const PROJECT = process.env.DAKKA_TEST_PROJECT || 'demo-dakka';
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const T = await import('../public/tracking.js');
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
  let n = 0;
  const ok = async (p, label) => { try { await assertSucceeds(p); n++; } catch (e) { console.error('EXPECTED ALLOW:', label); throw e; } };
  const no = async (p, label) => { try { await assertFails(p); n++; } catch (e) { console.error('EXPECTED DENY:', label); throw e; } };
  const admin = fn => env.withSecurityRulesDisabled(c => fn(c.firestore()));
  try {
    await env.clearFirestore();
    await admin(async db => {
      for (const [id, role] of [['a', 'rest'], ['b', 'rest'], ['c', 'drv'], ['d', 'drv']]) await setDoc(doc(db, 'users', id), { name: id, phone: '', adult: true, role });
      await setDoc(doc(db, 'orders', 'o1'), { by: 'a', courier: 'c', status: 'taken', privacyVersion: 2 });
      await setDoc(doc(db, 'orders', 'o2'), { by: 'a', courier: null, status: 'open', privacyVersion: 2 });
      await setDoc(doc(db, 'orders', 'o3'), { by: 'a', courier: 'c', status: 'delivered', privacyVersion: 2 });
      await setDoc(doc(db, 'orders', 'o4'), { by: 'a', courier: 'c', status: 'picked', privacyVersion: 2 });
      // public positions need the rollout switch and a single-order active list (tracking-privacy-rules.cjs covers the multi-order cases)
      await setDoc(doc(db, 'config', 'rollout'), { loadsStrict: true });
      await setDoc(doc(db, 'loads', 'c'), { ids: ['o1'] });
    });
    const ctx = id => env.authenticatedContext(id, { email_verified: true }).firestore();
    const a = ctx('a'), b = ctx('b'), c = ctx('c'), d = ctx('d'), anon = env.unauthenticatedContext().firestore();
    // A second, independent visitor (separate SDK instance and cache) for fresh server reads.
    const fresh = () => env.unauthenticatedContext().firestore();
    const now = () => Date.now();
    const link = (db, orderId, token, { by = 'a', ttl = 6 * 3600e3, status = 'assigned', extra = {}, pos = null, setPrivate = true } = {}) => {
      const B = writeBatch(db), exp = now() + ttl;
      B.set(doc(db, 'trackKeys', token), { orderId, by, revoked: false, createdAt: now() });
      B.set(doc(db, 'tracks', token), { status, pos, posAt: null, expiresAt: exp, ...extra });
      if (setPrivate) B.set(doc(db, 'orders', orderId, 'private', 'track'), { token, expiresAt: exp });
      return B.commit();
    };
    const endBatch = (db, B, token) => { B.update(doc(db, 'trackKeys', token), { revoked: true }); B.update(doc(db, 'tracks', token), { status: 'ended', pos: null, posAt: null }); };
    const t1 = T.newToken(), t2 = T.newToken(), t3 = T.newToken(), t4 = T.newToken(), tx = T.newToken();

    // --- creation and ownership ---
    await no(link(b, 'o1', tx, { by: 'b' }), 'non-owner sender creates link');
    await no(link(c, 'o1', tx, { by: 'c' }), 'courier creates link');
    await no(link(a, 'o1', tx, { ttl: 25 * 3600e3 }), 'ttl > 24 h');
    await no(link(a, 'o1', tx, { ttl: 30e3 }), 'ttl < 60 s');
    await no(link(a, 'o1', tx, { extra: { orderId: 'o1' } }), 'public doc with internal id');
    await no(link(a, 'o1', tx, { pos: { lat: 32.08, lng: 34.78 } }), 'position at creation');
    await no(link(a, 'o1', tx, { status: 'onway' }), 'status not matching the order');
    await no(link(a, 'o1', 'short-token'), 'malformed token');
    await no(link(a, 'o3', tx, { status: 'ended' }), 'link for a delivered order');
    await ok(link(a, 'o1', t1), 'owner creates link (6 h)');
    await no(link(a, 'o1', t2), 'second active link without revoking the first');

    // --- public read ---
    const snap = await getDoc(doc(anon, 'tracks', t1));
    if (Object.keys(snap.data()).sort().join() !== 'expiresAt,pos,posAt,status') throw new Error('public doc exposes extra fields: ' + Object.keys(snap.data()));
    n++;
    await ok(getDoc(doc(anon, 'tracks', t1)), 'anonymous visitor reads by exact token');
    await no(getDocs(query(collection(anon, 'tracks'), limit(5))), 'enumerate tracks');
    await no(getDoc(doc(anon, 'trackKeys', t1)), 'read trackKeys');
    await no(getDoc(doc(a, 'trackKeys', t1)), 'owner reads trackKeys');
    await no(getDoc(doc(anon, 'orders', 'o1')), 'visitor reads order');
    await no(getDoc(doc(anon, 'orders', 'o1', 'private', 'track')), 'visitor reads private/track');
    await no(getDoc(doc(anon, 'orders', 'o1', 'live', 'pos')), 'visitor reads precise live position');
    await ok(getDoc(doc(c, 'orders', 'o1', 'private', 'track')), 'assigned courier reads the token');
    await no(getDoc(doc(d, 'orders', 'o1', 'private', 'track')), 'other courier reads the token');
    await no(getDoc(doc(anon, 'tracks', T.newToken())), 'unknown token');

    // --- courier mirror and position ---
    const P = (lat, lng, posAt) => ({ status: 'onway', pos: { lat, lng }, posAt });
    await ok(updateDoc(doc(c, 'tracks', t1), { status: 'assigned', pos: null, posAt: null }), 'courier mirrors taken');
    await no(updateDoc(doc(c, 'tracks', t1), P(32.08, 34.78, now())), 'position while taken (not picked)');
    await admin(db => updateDoc(doc(db, 'orders', 'o1'), { status: 'picked' }));
    await no(updateDoc(doc(d, 'tracks', t1), P(32.08, 34.78, now())), 'other courier writes position');
    await no(updateDoc(doc(c, 'tracks', t1), P(32.0801, 34.78, now())), 'precise (off-grid) position');
    await no(updateDoc(doc(c, 'tracks', t1), { ...P(32.08, 34.78, now()), expiresAt: now() + 48 * 3600e3 }), 'courier extends expiry');
    await no(updateDoc(doc(c, 'tracks', t1), { status: 'ended', pos: null, posAt: null }), 'courier ends link');
    await no(updateDoc(doc(c, 'tracks', t1), P(32.08, 34.78, now() + 10 * 60000)), 'position timestamp far in the future');
    const p0 = now();
    await ok(updateDoc(doc(c, 'tracks', t1), P(32.08, 34.78, p0)), 'courier publishes grid position while picked');
    await no(updateDoc(doc(c, 'tracks', t1), P(32.082, 34.78, p0 + 5000)), 'throttle: update after 5 s');
    await ok(updateDoc(doc(c, 'tracks', t1), P(32.082, 34.78, p0 + 30000)), 'update after 30 s');
    await admin(db => setDoc(doc(db, 'blocked', 'c'), { at: 1 }));
    await no(updateDoc(doc(c, 'tracks', t1), P(32.084, 34.78, p0 + 60000)), 'blocked courier');
    await admin(async db => { const { deleteDoc } = require('firebase/firestore'); await deleteDoc(doc(db, 'blocked', 'c')); });

    // --- open listener: revocation must cut it and must not leave a position behind ---
    const events = [];
    const unsub = onSnapshot(doc(anon, 'tracks', t1), s => events.push({ t: 'data', pos: s.data()?.pos || null, status: s.data()?.status }), e => events.push({ t: 'error', code: e.code }));
    await wait(800);
    // Rotation t1 -> t2 must be atomic: a rotation that does not end the old public doc is rejected.
    {
      const B = writeBatch(a);
      B.update(doc(a, 'trackKeys', t1), { revoked: true });
      B.set(doc(a, 'trackKeys', t2), { orderId: 'o1', by: 'a', revoked: false, createdAt: now() });
      B.set(doc(a, 'tracks', t2), { status: 'onway', pos: null, posAt: null, expiresAt: now() + 3600e3 });
      B.set(doc(a, 'orders', 'o1', 'private', 'track'), { token: t2, expiresAt: now() + 3600e3 });
      await no(B.commit(), 'rotation without ending the old link (position kept)');
    }
    {
      const exp = now() + 3600e3, B = writeBatch(a);
      endBatch(a, B, t1);
      B.set(doc(a, 'trackKeys', t2), { orderId: 'o1', by: 'a', revoked: false, createdAt: now() });
      B.set(doc(a, 'tracks', t2), { status: 'onway', pos: null, posAt: null, expiresAt: exp });
      B.set(doc(a, 'orders', 'o1', 'private', 'track'), { token: t2, expiresAt: exp });
      await ok(B.commit(), 'atomic rotation t1 -> t2');
    }
    await wait(1200);
    unsub();
    const after = events.slice(events.findIndex(e => e.status === 'ended' || e.t === 'error'));
    const leaked = events.filter((e, i) => i >= events.length - after.length && e.pos);
    if (!events.some(e => e.t === 'data' && e.pos)) throw new Error('listener never received the live position');
    if (!after.length || leaked.length) throw new Error('listener not cut / position leaked after revocation: ' + JSON.stringify(events));
    console.log('  open listener on revocation ->', JSON.stringify(after.map(e => e.t === 'error' ? 'error:' + e.code : 'data:' + e.status + (e.pos ? '+pos' : ''))));
    n++;
    await no(getDoc(doc(anon, 'tracks', t1)), 'old token after rotation');
    await ok(getDoc(doc(anon, 'tracks', t2)), 'new token after rotation');
    await no(updateDoc(doc(a, 'trackKeys', t1), { revoked: false }), 'un-revoke');
    await no(updateDoc(doc(c, 'tracks', t1), P(32.08, 34.78, now())), 'courier writes to revoked token');

    // --- delivery-confirmation request stops position sharing ---
    await ok(updateDoc(doc(c, 'tracks', t2), P(32.08, 34.78, now())), 'position on new token');
    await admin(db => updateDoc(doc(db, 'orders', 'o1'), { deliveryRequestedAt: now() }));
    await no(updateDoc(doc(c, 'tracks', t2), P(32.082, 34.78, now() + 30000)), 'position after delivery request');
    await ok(updateDoc(doc(c, 'tracks', t2), { status: 'onway', pos: null, posAt: null }), 'courier clears position');

    // --- order delivered (e.g. by an older client that does not end tracking) ---
    const ev2 = [];
    await ok(updateDoc(doc(c, 'tracks', t2), { status: 'onway', pos: null, posAt: null }), 'noop clear');
    const unsub2 = onSnapshot(doc(anon, 'tracks', t2), s => ev2.push({ t: 'data', pos: s.data()?.pos || null, status: s.data()?.status }), e => ev2.push({ t: 'error', code: e.code }));
    await wait(800);
    await admin(db => updateDoc(doc(db, 'orders', 'o1'), { status: 'delivered' }));
    await no(getDocFromServer(doc(fresh(), 'tracks', t2)), 'fresh read after delivery');
    await no(updateDoc(doc(c, 'tracks', t2), P(32.08, 34.78, now() + 60000)), 'courier position after delivery');
    await ok(updateDoc(doc(a, 'tracks', t2), { status: 'ended', pos: null, posAt: null }), 'owner ends after delivery');
    await wait(1200); unsub2();
    console.log('  open listener on delivery ->', JSON.stringify(ev2.map(e => e.t === 'error' ? 'error:' + e.code : 'data:' + e.status + (e.pos ? '+pos' : ''))));
    if (ev2.slice(1).some(e => e.pos)) throw new Error('position delivered after delivery');
    n++;

    // --- expiry with an already-open listener; the client ignores its local timer ---
    await admin(async db => { await updateDoc(doc(db, 'orders', 'o2'), { status: 'picked', courier: 'c' }); await setDoc(doc(db, 'loads', 'c'), { ids: ['o2'] }); });
    await ok(link(a, 'o2', t3, { status: 'onway' }), 'link on o2');
    await admin(db => updateDoc(doc(db, 'tracks', t3), { expiresAt: now() + 3000 })); // shorten for the test
    const ev3 = [];
    const unsub3 = onSnapshot(doc(anon, 'tracks', t3), s => ev3.push({ t: 'data', pos: s.data()?.pos || null }), e => ev3.push({ t: 'error', code: e.code }));
    await ok(updateDoc(doc(c, 'tracks', t3), P(32.08, 34.78, now())), 'position before expiry');
    await wait(4000);
    await no(getDocFromServer(doc(fresh(), 'tracks', t3)), 'fresh read after expiry');
    await no(updateDoc(doc(c, 'tracks', t3), P(32.082, 34.78, now() + 30000)), 'courier position after expiry');
    await ok(updateDoc(doc(a, 'tracks', t3), { status: 'ended', pos: null, posAt: null }), 'owner ends expired link');
    await wait(1200); unsub3();
    console.log('  open listener on expiry (local timer ignored) ->', JSON.stringify(ev3.map(e => e.t === 'error' ? 'error:' + e.code : 'data' + (e.pos ? '+pos' : ''))));
    const lastPosIdx = ev3.map(e => !!e.pos).lastIndexOf(true);
    if (ev3.filter(e => e.pos).length > 1) throw new Error('new position delivered after expiry');
    n++;

    // --- order cancelled while the link is live (e.g. by an older client that does not end tracking) ---
    await admin(db => setDoc(doc(db, 'loads', 'c'), { ids: ['o4'] }));
    await ok(link(a, 'o4', t4, { status: 'onway' }), 'link on o4 (picked)');
    await ok(updateDoc(doc(c, 'tracks', t4), P(32.08, 34.78, now())), 'position before cancellation');
    await ok(getDocFromServer(doc(fresh(), 'tracks', t4)), 'public read before cancellation');
    await admin(db => updateDoc(doc(db, 'orders', 'o4'), { status: 'cancelled', cancelReason: 'synthetic', cancelledAt: now() }));
    await no(getDocFromServer(doc(fresh(), 'tracks', t4)), 'fresh read after cancellation');
    await no(updateDoc(doc(c, 'tracks', t4), P(32.082, 34.78, now() + 30000)), 'courier position after cancellation');
    await ok(updateDoc(doc(a, 'tracks', t4), { status: 'ended', pos: null, posAt: null }), 'owner ends after cancellation');
    await no(getDoc(doc(anon, 'tracks', t4)), 'ended link after cancellation');

    // --- revoke without replacement; blocked owner can still revoke ---
    await admin(db => setDoc(doc(db, 'blocked', 'a'), { at: 1 }));
    {
      const B = writeBatch(a); endBatch(a, B, t3);
      B.update(doc(a, 'orders', 'o2', 'private', 'track'), { token: null, expiresAt: null });
      await ok(B.commit(), 'blocked owner revokes (no replacement)');
    }
    await no(getDoc(doc(anon, 'tracks', t3)), 'revoked token');

    console.log(`tracking-rules.cjs: ${n} security checks passed`);
  } finally { await env.cleanup(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
