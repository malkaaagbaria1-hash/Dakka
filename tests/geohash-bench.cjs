// Before/after comparison of the open-orders query, on the LOCAL EMULATOR with synthetic data only.
// Run: npm run bench:geohash
//
// Measured: documents returned by each query (snapshot.size) and number of queries.
// Estimated: billable reads, using Firestore's documented rule "1 read per document returned,
// minimum 1 read per query". The emulator does not bill, so this is an estimate, not an invoice.
// Timings are emulator round-trips on this machine and are NOT production latency.
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { doc, collection, setDoc, getDocs, writeBatch, query, where, orderBy, startAt, endAt, limit } = require('firebase/firestore');
const { readFileSync } = require('node:fs');

const SIZES = (process.env.BENCH_ORDERS || '300,1000,3000').split(',').map(Number);
const LEGACY_SHARE = 0.1;    // orders from older clients (no geohash field)
const NOGEO_SHARE = 0.05;    // orders whose address was not geocoded (fromGeo null)
const LIMIT = 100;           // same limit as db.js

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
let rand = rng(20261213);
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
const CITIES = [
  { name: 'Tel Aviv', lat: 32.08, lng: 34.78, w: 0.40, sd: 0.06 },
  { name: 'Jerusalem', lat: 31.77, lng: 35.21, w: 0.20, sd: 0.05 },
  { name: 'Haifa', lat: 32.79, lng: 34.99, w: 0.15, sd: 0.05 },
  { name: "Be'er Sheva", lat: 31.25, lng: 34.79, w: 0.10, sd: 0.04 },
];

(async () => {
  const G = await import('../public/geo.js');
  const env = await initializeTestEnvironment({ projectId: process.env.DAKKA_TEST_PROJECT || 'demo-dakka', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
  try {
   for (const N of SIZES) {
    rand = rng(20261213);
    await env.clearFirestore();
    const seeded = [];
    await env.withSecurityRulesDisabled(async c => {
      const db = c.firestore();
      await setDoc(doc(db, 'users', 'courier'), { name: 'c', phone: '', adult: true, role: 'drv' });
      let b = writeBatch(db), inBatch = 0;
      for (let i = 0; i < N; i++) {
        let p;
        const r = rand(); let acc = 0, city = null;
        for (const cty of CITIES) { acc += cty.w; if (r < acc) { city = cty; break; } }
        p = city ? { lat: city.lat + gauss() * city.sd, lng: city.lng + gauss() * city.sd } : { lat: 29.6 + rand() * 3.6, lng: 34.3 + rand() * 1.5 };
        const kind = rand() < NOGEO_SHARE ? 'nogeo' : rand() < LEGACY_SHARE ? 'legacy' : 'new';
        const fromGeo = kind === 'nogeo' ? null : G.roundPublic(p);
        const o = { status: 'open', privacyVersion: 2, by: 's' + (i % 50), courier: null, price: 25, createdAt: 1, fromGeo, toGeo: null, from: '', to: '', notes: '' };
        if (kind !== 'legacy') o.geohash = G.orderGeohash(fromGeo);
        const id = 'o' + String(i).padStart(5, '0');
        b.set(doc(db, 'orders', id), o); seeded.push({ id, kind, fromGeo });
        if (++inBatch === 400) { await b.commit(); b = writeBatch(db); inBatch = 0; }
      }
      if (inBatch) await b.commit();
    });

    const db = env.authenticatedContext('courier', { email_verified: true }).firestore();
    const col = collection(db, 'orders');
    const run = async q => { const t = performance.now(); const s = await getDocs(q); return { docs: s.docs.map(d => ({ id: d.id, ...d.data() })), size: s.size, ms: performance.now() - t }; };
    const billable = sizes => sizes.reduce((n, s) => n + Math.max(1, s), 0);
    // Warm-up so the first measurement does not include emulator start-up cost.
    await run(query(col, where('privacyVersion', '==', 2), where('status', '==', 'open'), limit(1)));

    const rows = [];
    for (const cty of CITIES) {
      const center = { lat: cty.lat, lng: cty.lng };
      for (const radius of [5, 15, 50]) {
        const truthAll = seeded.filter(o => { const d = G.distanceKm(center, o.fromGeo); return d != null && d <= radius; });
        const truthNew = truthAll.filter(o => o.kind === 'new');

        // BEFORE (current main): first 100 open orders, then client-side distance filter.
        const before = await run(query(col, where('privacyVersion', '==', 2), where('status', '==', 'open'), limit(LIMIT)));
        const beforeShown = G.filterNearby(before.docs, center, radius);

        // AFTER: geohash ranges around the centre (radius + slack, as the UI queries), merged, exact filter.
        const qr = radius + G.slackKm(radius);
        const ranges = G.queryBounds(center, qr);
        const parts = [];
        let ms = 0;
        for (const [s, e] of ranges) {
          const r = await run(query(col, where('privacyVersion', '==', 2), where('status', '==', 'open'), orderBy('geohash'), startAt(s), endAt(e), limit(LIMIT)));
          parts.push(r); ms += r.ms;
        }
        const merged = G.mergeById(parts.map(p => p.docs));
        const afterShown = G.filterNearby(merged, center, radius);
        const dupes = parts.reduce((n, p) => n + p.size, 0) - merged.length;
        const truncated = parts.filter(p => p.size === LIMIT).length;
        // Same ranges WITHOUT the limit: checks the algorithm itself (coverage), independent of the limit policy.
        const unl = [];
        for (const [s, e] of ranges) unl.push(await run(query(col, where('privacyVersion', '==', 2), where('status', '==', 'open'), orderBy('geohash'), startAt(s), endAt(e))));
        const unlMerged = G.mergeById(unl.map(p => p.docs));
        const unlShown = G.filterNearby(unlMerged, center, radius);
        const unlRecallNew = truthNew.length ? unlShown.filter(o => truthNew.some(t => t.id === o.id)).length / truthNew.length : 1;
        const unlDocs = unl.reduce((n, p) => n + p.size, 0);

        rows.push({
          city: cty.name, radius, truthAll: truthAll.length, truthNew: truthNew.length,
          bQueries: 1, bDocs: before.size, bBill: billable([before.size]), bShown: beforeShown.length,
          bRecall: truthAll.length ? beforeShown.length / truthAll.length : 1, bMs: before.ms,
          aQueries: ranges.length, aDocs: parts.reduce((n, p) => n + p.size, 0), aBill: billable(parts.map(p => p.size)),
          aShown: afterShown.length, aRecallNew: truthNew.length ? afterShown.filter(o => truthNew.some(t => t.id === o.id)).length / truthNew.length : 1,
          aRecallAll: truthAll.length ? afterShown.length / truthAll.length : 1, aMs: ms, dupes, truncated,
          precision: merged.length ? afterShown.length / merged.length : 1,
          unlDocs, unlBill: billable(unl.map(p => p.size)), unlRecallNew, unlPrecision: unlMerged.length ? unlShown.length / unlMerged.length : 1,
        });
      }
    }
    // Reference: reading every open order with no limit (what "show all" would need to be complete).
    const full = await run(query(col, where('privacyVersion', '==', 2), where('status', '==', 'open')));

    const pct = x => (x * 100).toFixed(0) + '%';
    console.log(`\nSynthetic dataset: ${N} open orders (${seeded.filter(o => o.kind === 'new').length} with geohash, ${seeded.filter(o => o.kind === 'legacy').length} legacy without geohash, ${seeded.filter(o => o.kind === 'nogeo').length} without location). Limit per query: ${LIMIT}.`);
    console.log(`Reference - all open orders, no limit: ${full.size} documents measured, ${billable([full.size])} estimated billable reads.\n`);
    console.log('| Centre | Radius | True nearby (all / with hash) | BEFORE: docs / est. reads | BEFORE shown (recall) | AFTER: queries | AFTER: docs / est. reads | AFTER shown | AFTER recall (hash / all) | Ranges at limit | Duplicates | Unlimited ranges: docs / est. reads | Unlimited recall (hash) | In-radius share (unlimited) |');
    console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const r of rows) console.log(`| ${r.city} | ${r.radius} km | ${r.truthAll} / ${r.truthNew} | ${r.bDocs} / ${r.bBill} | ${r.bShown} (${pct(r.bRecall)}) | ${r.aQueries} | ${r.aDocs} / ${r.aBill} | ${r.aShown} | ${pct(r.aRecallNew)} / ${pct(r.aRecallAll)} | ${r.truncated} | ${r.dupes} | ${r.unlDocs} / ${r.unlBill} | ${pct(r.unlRecallNew)} | ${pct(r.unlPrecision)} |`);
    const t = rows.reduce((a, r) => ({ b: a.b + r.bMs, a: a.a + r.aMs }), { b: 0, a: 0 });
    console.log(`\nEmulator timings, average per scenario (this machine, NOT production latency): before ${(t.b / rows.length).toFixed(1)} ms (1 query), after ${(t.a / rows.length).toFixed(1)} ms (${(rows.reduce((n, r) => n + r.aQueries, 0) / rows.length).toFixed(1)} sequential queries; the app runs them in parallel as listeners).`);
   }
  } finally { await env.cleanup(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
