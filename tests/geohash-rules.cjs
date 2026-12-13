// Security Rules tests for the optional `geohash` field and nearby queries.
// Run inside the emulator: npm run test:rules
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, collection, setDoc, getDocs, updateDoc, writeBatch, query, where, orderBy, startAt, endAt, limit } = require('firebase/firestore');
const { readFileSync } = require('node:fs');

(async () => {
  const G = await import('../public/geo.js');
  const env = await initializeTestEnvironment({ projectId: process.env.DAKKA_TEST_PROJECT || 'demo-dakka', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
  let n = 0;
  const ok = async p => { await assertSucceeds(p); n++; };
  const no = async p => { await assertFails(p); n++; };
  try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async c => {
      const db = c.firestore();
      for (const [id, role] of [['a', 'rest'], ['c', 'drv']]) await setDoc(doc(db, 'users', id), { name: id, phone: '', adult: true, role });
    });
    const ctx = id => env.authenticatedContext(id, { email_verified: true }).firestore();
    const a = ctx('a'), c = ctx('c');
    const approx = { lat: 32.08, lng: 34.78 };
    const base = extra => ({ rest: 'r', from: '', to: '', time: '12:00', day: '2026-12-13', price: 25, cash: 0, notes: '', status: 'open', by: 'a', byName: 'a', courier: null, createdAt: Date.now(), fromGeo: approx, toGeo: null, km: 3, privacyVersion: 2, ...extra });
    // Same three-document batch db.js add() writes.
    const publish = (db, id, order) => {
      const b = writeBatch(db);
      b.set(doc(db, 'orders', id), order);
      b.set(doc(db, 'orders', id, 'private', 'contact'), { phone: '', courierPhone: '', from: 'x', to: 'y', notes: '', fromGeo: approx, toGeo: null });
      b.set(doc(db, 'orders', id, 'secret', 'code'), { code: '1234' });
      return b.commit();
    };
    const h = G.orderGeohash(approx);

    await ok(publish(a, 'new', base({ geohash: h })));                    // new client
    await ok(publish(a, 'legacy', base({})));                             // older client: no field (backward compatible)
    await ok(publish(a, 'nogeo', base({ fromGeo: null, geohash: null }))); // address not geocoded
    await no(publish(a, 'bad1', base({ geohash: 'SV8W' })));              // upper case
    await no(publish(a, 'bad2', base({ geohash: 'sv8a' })));              // 'a' not in alphabet
    await no(publish(a, 'bad3', base({ geohash: 'x'.repeat(13) })));     // too long
    await no(publish(a, 'bad4', base({ geohash: 12345 })));               // not a string
    await no(publish(a, 'bad5', base({ fromGeo: null, geohash: h })));    // hash without public location
    await no(publish(c, 'bad6', base({ by: 'c', geohash: h })));          // courier cannot publish

    // Hash is immutable after creation (no update path lists it).
    await no(updateDoc(doc(a, 'orders', 'new'), { geohash: 'sv8' }));

    // Nearby query is allowed for a verified courier and denied for a sender.
    const [s, e] = G.queryBounds(approx, 15)[0];
    const nearQ = db => query(collection(db, 'orders'), where('privacyVersion', '==', 2), where('status', '==', 'open'), orderBy('geohash'), startAt(s), endAt(e), limit(100));
    await ok(getDocs(nearQ(c)));
    await no(getDocs(nearQ(a)));
    await no(getDocs(nearQ(env.authenticatedContext('c', { email_verified: false }).firestore())));

    // Privacy: the public document carries no precise address fields.
    const all = await getDocs(query(collection(c, 'orders'), where('privacyVersion', '==', 2), where('status', '==', 'open')));
    for (const d of all.docs) { const x = d.data(); if (x.from !== '' || x.to !== '' || x.toGeo !== null) throw new Error('public order leaks address'); }
    n++;

    console.log(`geohash-rules.cjs: ${n} rules checks passed`);
  } finally { await env.cleanup(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
