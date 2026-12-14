// M2 security tests (emulator, synthetic data): capacity, batch acceptance, direct-delivery-only orders,
// existing assignments, concurrent acceptance, forged lists, and the migration / rollout switch incl. failures.
// Run: firebase emulators:exec --only firestore --project demo-dakka "node --no-warnings tests/multi-delivery-rules.cjs"
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, runTransaction, collection, query, where } = require('firebase/firestore');
const { readFileSync } = require('node:fs');

const PROJECT = process.env.DAKKA_TEST_PROJECT || 'demo-dakka';

(async () => {
  const M = await import('../tools/loads-migration.mjs');
  const T = await import('../public/tracking.js');
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
  let n = 0;
  const ok = async (p, label) => { try { await assertSucceeds(p); n++; } catch (e) { console.error('EXPECTED ALLOW:', label, String(e.message).slice(0, 160)); throw e; } };
  const no = async (p, label) => { try { await assertFails(p); n++; } catch (e) { console.error('EXPECTED DENY:', label); throw e; } };
  const is = (c, label, info = '') => { if (!c) { console.error('CHECK FAILED:', label, info); throw new Error(label); } n++; };
  const A = async fn => { let v; await env.withSecurityRulesDisabled(async c => { v = await fn(c.firestore()); }); return v; };
  const now = () => Date.now();
  try {
    await env.clearFirestore();
    const base = { rest: 'R', from: '', to: '', time: '12:00', day: '2026-12-14', price: 30, cash: 0, notes: '', byName: 'R', fromGeo: { lat: 32.08, lng: 34.78 }, toGeo: null, km: 4, privacyVersion: 2 };
    const mk = (db, id, by, status = 'open', courier = null, extra = {}) => Promise.all([
      setDoc(doc(db, 'orders', id), { ...base, createdAt: now(), by, status, courier, ...(courier ? { courierName: courier, takenAt: now() } : {}), ...extra }),
      setDoc(doc(db, 'orders', id, 'private', 'contact'), { phone: '050', courierPhone: '', from: 'x', to: 'y', notes: '', fromGeo: null, toGeo: null })]);
    await A(async db => {
      for (const [u, role] of [['r1', 'rest'], ['r2', 'rest'], ...['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11'].map(c => [c, 'drv'])]) await setDoc(doc(db, 'users', u), { name: u, phone: '', adult: true, role });
      for (const id of ['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8', 'o9', 'x1', 'x2', 'x3', 'p1', 'p2', 'w1', 'w2', 'w3']) await mk(db, id, 'r1');
      await mk(db, 'S1', 'r2', 'open', null, { solo: true }); await mk(db, 'S2', 'r2', 'open', null, { solo: true }); await mk(db, 'S3', 'r2', 'open', null, { solo: true });
      // existing assignments from before the lists (legacy): c5 has 1, c6 has 4 (over the cap), c7 has 2 incl. a solo order
      await mk(db, 'L1', 'r1', 'picked', 'c5');
      for (const x of ['L2', 'L3', 'L4', 'L5']) await mk(db, x, 'r1', 'taken', 'c6');
      await mk(db, 'L6', 'r1', 'picked', 'c7', { solo: true }); await mk(db, 'L7', 'r2', 'taken', 'c7');
      // L7 has a public position left over from the legacy client (stale snapshot the migration must clear)
      const t = T.newToken(), exp = now() + 3600e3;
      await setDoc(doc(db, 'trackKeys', t), { orderId: 'L6', by: 'r1', revoked: false, createdAt: now() });
      await setDoc(doc(db, 'tracks', t), { status: 'onway', pos: { lat: 32.08, lng: 34.78 }, posAt: now(), expiresAt: exp });
      await setDoc(doc(db, 'orders', 'L6', 'private', 'track'), { token: t, expiresAt: exp });
      // no config document at all: rules must treat it as "switch off"
    });
    const ctx = u => env.authenticatedContext(u, { email_verified: true }).firestore();
    const C = Object.fromEntries(['r1', 'r2', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11'].map(u => [u, ctx(u)]));
    const get = async (...p) => A(async db => { const d = await getDoc(doc(db, ...p)); return d.exists() ? d.data() : null; });
    // the client's acceptance shape: orders + contacts + list in one transaction
    const take = (u, ids, list, { legacy = false } = {}) => runTransaction(C[u], async t => {
      for (const id of ids) { const s = await t.get(doc(C[u], 'orders', id)); if (s.data().status !== 'open') throw new Error('not-open'); }
      for (const id of ids) { t.update(doc(C[u], 'orders', id), { status: 'taken', courier: u, courierName: u, takenAt: now() }); t.update(doc(C[u], 'orders', id, 'private', 'contact'), { courierPhone: '050' }); }
      if (!legacy) t.set(doc(C[u], 'loads', u), { ids: list });
    });
    const status = async id => (await get('orders', id)).status;

    // ---------------- direct delivery only (solo) ----------------
    const create = (u, id, extra) => { const b = writeBatch(C[u]);
      b.set(doc(C[u], 'orders', id), { ...base, createdAt: now(), by: u, status: 'open', courier: null, ...extra });
      b.set(doc(C[u], 'orders', id, 'private', 'contact'), { phone: '050', courierPhone: '', from: 'synthetic', to: 'synthetic', notes: '', fromGeo: null, toGeo: null });
      b.set(doc(C[u], 'orders', id, 'secret', 'code'), { code: '1234' }); return b.commit(); };
    await ok(create('r1', 'N1', { solo: true }), 'sender creates a direct-delivery-only order');
    await no(create('r1', 'N2', { solo: 'yes' }), 'solo must be a boolean');
    await no(updateDoc(doc(C.r1, 'orders', 'N1'), { solo: false }), 'sender cannot change solo after creation');
    await no(updateDoc(doc(C.r1, 'orders', 'N1'), { status: 'cancelled', cancelReason: 'x', cancelledAt: now(), solo: false }), 'solo change hidden in a cancellation');
    await no(take('c1', ['S1'], null, { legacy: true }), 'legacy acceptance of a solo order (no list) is refused');
    await ok(take('c1', ['S1'], ['S1']), 'solo order accepted alone through the list');
    await no(take('c1', ['o1'], ['S1', 'o1']), 'courier holding a solo order cannot add another');
    await ok(take('c2', ['o1'], ['o1']), 'c2 takes o1');
    await no(take('c2', ['S2'], ['o1', 'S2']), 'courier with an order cannot add a solo order');
    await no(take('c3', ['S2', 'o2'], ['S2', 'o2']), 'batch containing a solo order');
    is(await status('S2') === 'open' && await status('o2') === 'open', 'denied batch left both orders open (atomic)');

    // ---------------- batch acceptance and capacity ----------------
    await ok(take('c3', ['o2', 'o3', 'o4'], ['o2', 'o3', 'o4']), 'batch of 3 in one transaction');
    is(JSON.stringify((await get('loads', 'c3')).ids) === '["o2","o3","o4"]', 'list after the batch');
    await no(take('c4', ['o5', 'o6', 'o7', 'o8'], ['o5', 'o6', 'o7', 'o8']), 'batch of 4 (over capacity)');
    is((await Promise.all(['o5', 'o6', 'o7', 'o8'].map(status))).every(s => s === 'open'), 'over-capacity batch: nothing taken (atomic)');
    await ok(take('c4', ['o5', 'o6'], ['o5', 'o6']), 'c4 takes 2');
    await no(take('c4', ['o7', 'o8'], ['o5', 'o6', 'o7', 'o8']), 'two more while holding two (would be 4)');
    await no(take('c4', ['o7'], ['o7', 'o8']), 'replace the list to make room (drops active orders)');
    await no(take('c4', ['o7', 'o8'], ['o7', 'o8']), 'list without the existing assignments');
    await ok(take('c4', ['o7'], ['o5', 'o6', 'o7']), 'third order with the existing two kept');
    await no(take('c8', ['o2'], ['o2']), 'batch with an order already taken by another courier');
    // forged lists
    await no(setDoc(doc(C.c8, 'loads', 'c8'), { ids: ['o9'] }), 'list naming an open order not accepted');
    await no(setDoc(doc(C.c8, 'loads', 'c8'), { ids: [123] }), 'list with a non-string entry');
    await no(setDoc(doc(C.c8, 'loads', 'c8'), { ids: 'o9' }), 'ids not a list');
    await no(setDoc(doc(C.c8, 'loads', 'c8'), { ids: [], cap: 9 }), 'extra field (e.g. a forged capacity)');
    await no(setDoc(doc(C.c8, 'loads', 'c3'), { ids: [] }), 'another courier\'s list');
    await no(deleteDoc(doc(C.c3, 'loads', 'c3')), 'delete own list (would reset to legacy)');
    await no(setDoc(doc(C.c3, 'loads', 'c3'), { ids: [] }), 'empty own list while 3 are active');

    // ---------------- concurrent acceptance ----------------
    const race = await Promise.allSettled([take('c8', ['x1', 'x2'], ['x1', 'x2']), take('c2', ['x2', 'x3'], ['o1', 'x2', 'x3'])]);
    is(race.filter(r => r.status === 'fulfilled').length === 1, 'overlapping batches: exactly one wins');
    const owner = { x1: (await get('orders', 'x1')).courier, x2: (await get('orders', 'x2')).courier, x3: (await get('orders', 'x3')).courier };
    is(race[0].status === 'fulfilled' ? owner.x1 === 'c8' && owner.x2 === 'c8' && owner.x3 === null : owner.x1 === null && owner.x2 === 'c2' && owner.x3 === 'c2', 'no partial batch', JSON.stringify(owner));
    // same courier, two devices at once (each believes its list is current)
    const devA = ctx('c1'), devB = ctx('c1');
    await A(db => updateDoc(doc(db, 'orders', 'S1'), { status: 'delivered' }));
    await ok(setDoc(doc(C.c1, 'loads', 'c1'), { ids: [] }), 'c1 prunes the delivered solo order');
    const two = (db, id) => runTransaction(db, async t => { const l = await t.get(doc(db, 'loads', 'c1')); const s = await t.get(doc(db, 'orders', id)); if (s.data().status !== 'open') throw new Error('not-open');
      t.update(doc(db, 'orders', id), { status: 'taken', courier: 'c1', courierName: 'c1', takenAt: now() }); t.update(doc(db, 'orders', id, 'private', 'contact'), { courierPhone: '050' }); t.set(doc(db, 'loads', 'c1'), { ids: [...l.data().ids, id] }); });
    await Promise.allSettled([two(devA, 'p1'), two(devB, 'p2')]);
    const l1 = (await get('loads', 'c1')).ids, act1 = (await A(async db => (await getDocs(query(collection(db, 'orders'), where('courier', '==', 'c1'), where('status', 'in', ['taken', 'picked'])))).docs.map(d => d.id)));
    is(act1.length >= 1 && act1.every(x => l1.includes(x)), 'two devices: every accepted order is in the list', JSON.stringify({ l1, act1 }));

    // ---------------- existing assignments before the switch ----------------
    await ok(take('c5', ['o8'], ['L1', 'o8']), 'transitional: courier with a legacy order starts a list including it');
    await ok(take('c6', ['o9'], null, { legacy: true }), 'transitional: legacy courier (no list) can still accept: capacity NOT enforced yet');
    is((await get('loads', 'c6')) === null, 'legacy acceptance wrote no list');

    // ---------------- migration ----------------
    // same semantics as the Admin adapter (tools/migrate-loads.mjs): one transaction per courier, never a blind overwrite
    const store = (failAfter = Infinity, hooks = {}) => { let calls = 0; return {
      activeOrders: () => A(async db => (await getDocs(query(collection(db, 'orders'), where('status', 'in', ['taken', 'picked'])))).docs.map(d => ({ id: d.id, courier: d.data().courier, status: d.data().status, takenAt: d.data().takenAt || 0, solo: d.data().solo === true }))),
      loads: () => A(async db => new Map((await getDocs(collection(db, 'loads'))).docs.map(d => [d.id, d.data().ids || []]))),
      track: id => A(async db => { const p = await getDoc(doc(db, 'orders', id, 'private', 'track')); const tk = p.exists() ? p.data().token : null; if (!tk) return null; const t = await getDoc(doc(db, 'tracks', tk)); return { token: tk, hasPos: t.exists() && t.data().pos != null && t.data().status !== 'ended' }; }),
      reconcile: async (uid, planIds, tokens) => {
        if (hooks.beforeReconcile) await hooks.beforeReconcile(uid);
        if (++calls > failAfter) throw new Error('simulated interruption');
        const r = await A(db => runTransaction(db, async t => {
          const l = await t.get(doc(db, 'loads', uid));
          const cur = l.exists() && Array.isArray(l.data().ids) ? l.data().ids.filter(x => typeof x === 'string') : [];
          const cand = [...new Set([...cur, ...planIds])], keep = [];
          for (const id of cand) { const o = await t.get(doc(db, 'orders', id)); if (o.exists() && o.data().courier === uid && ['taken', 'picked'].includes(o.data().status)) keep.push(id); }
          const trs = []; if (keep.length > 1) for (const k of tokens) trs.push(await t.get(doc(db, 'tracks', k)));
          t.set(doc(db, 'loads', uid), { ids: keep });
          for (const d of trs) if (d.exists() && d.data().pos != null) t.update(d.ref, { pos: null, posAt: null });
          return keep;
        }));
        if (hooks.afterReconcile) await hooks.afterReconcile(uid);
        return r;
      },
      commit: async ops => { if (hooks.beforeCommit) await hooks.beforeCommit(ops);
        return A(db => { const b = writeBatch(db); for (const o of ops) if (o.kind === 'strict') b.set(doc(db, 'config', 'rollout'), { loadsStrict: o.value }, { merge: true }); return b.commit(); }); },
      strict: () => A(async db => { const c = await getDoc(doc(db, 'config', 'rollout')); return c.exists() ? c.data().loadsStrict === true : null; }),
    }; };
    const dry = await M.migrateLoads(store(), { apply: false });
    is(dry.writes >= 2 && (await get('loads', 'c6')) === null, 'dry run writes nothing', JSON.stringify({ w: dry.writes }));
    is(dry.flags.some(f => f.uid === 'c6' && f.kind === 'over-cap' && f.n === 5), 'dry run flags the over-cap legacy courier', JSON.stringify(dry.flags));
    is(dry.flags.some(f => f.uid === 'c7' && f.kind === 'solo-batched'), 'dry run flags a solo order held together with another');
    let failed = null; try { await M.migrateLoads(store(1), { apply: true }); } catch (e) { failed = e.message; }
    is(failed === 'simulated interruption', 'interrupted migration reports the failure');
    const mid = await M.migrateLoads(store(), { apply: false });
    is(mid.writes > 0 && mid.writes < dry.writes, 'after the interruption some lists are still pending', JSON.stringify({ mid: mid.writes, dry: dry.writes }));
    // a legacy acceptance sneaks in between the interruption and the re-run
    await ok(take('c9', ['w1'], null, { legacy: true }), 'legacy acceptance (old client) during the migration window');
    // race: c9's updated client accepts w2 (list w1,w2) AFTER the migration planned ['w1'] for c9 and BEFORE its write
    let raced = false, right = null;
    const rerun = await M.migrateLoads(store(Infinity, { beforeReconcile: async uid => { if (uid !== 'c9' || raced) return; raced = true;
      await ok(take('c9', ['w2'], ['w1', 'w2']), 'race: client adds an order to its list between plan and migration write'); },
      afterReconcile: async uid => { if (uid === 'c9' && right === null) right = (await get('loads', 'c9')).ids; } }), { apply: true });
    is(JSON.stringify(right) === '["w1","w2"]', 'race: right after the migration write the list is still complete (no transient single-order list)', JSON.stringify(right));
    is(raced && rerun.applied > 0 && rerun.verified === true, 're-run completes and verifies the migration', JSON.stringify({ raced, a: rerun.applied, v: rerun.verified }));
    is(JSON.stringify((await get('loads', 'c9')).ids) === '["w1","w2"]', 'race: the order added meanwhile is NOT dropped by the migration', JSON.stringify((await get('loads', 'c9')).ids));
    const again = await M.migrateLoads(store(), { apply: false });
    is(again.writes === 0 && again.clears === 0, 'migration is idempotent (nothing left)');
    is(JSON.stringify((await get('loads', 'c5')).ids) === '["L1","o8"]', 'courier who already had a list: unchanged');
    is((await get('loads', 'c6')).ids.length >= 5, 'over-cap legacy courier: true list written (not truncated)');
    is((await get('loads', 'c7')).ids.length === 2, 'solo + other legacy courier: true list written');
    const trk = await get('tracks', (await get('orders', 'L6', 'private', 'track')).token);
    is(trk.pos === null && trk.status === 'onway', 'migration cleared the stale public position of a multi-order courier');

    // ---------------- switch on ----------------
    // pre-pass -> switch -> final pass: a legacy acceptance just before the switch is caught by the final pass
    const on = await M.setStrict(store(Infinity, { beforeCommit: async ops => { if (ops[0].value === true) await ok(take('c11', ['w3'], null, { legacy: true }), 'legacy acceptance between the pre-pass and the switch'); } }), true);
    is(on.ok && (await store().strict()) === true, 'switch on (pre-pass, switch, final pass)');
    is(JSON.stringify((await get('loads', 'c11')).ids) === '["w3"]' && on.migration.verified === true, 'final pass after the switch lists the late legacy acceptance');
    is(on.capacityEnforced === false && on.flags.some(f => f.uid === 'c6' && f.kind === 'over-cap'), 'capacity reported NOT enforced while a courier is over the cap', JSON.stringify(on.flags));
    await A(db => mk(db, 'q1', 'r1')); await A(db => mk(db, 'q2', 'r1'));
    await no(take('c10', ['q2'], null, { legacy: true }), 'strict: legacy acceptance refused (courier without a list)');
    await ok(take('c10', ['q2'], ['q2']), 'strict: the same courier accepts through a new list');
    await no(take('c6', ['q1'], [...(await get('loads', 'c6')).ids, 'q1']), 'strict: over-cap courier cannot add');
    await no(take('c2', ['q1'], null, { legacy: true }), 'strict: courier with a list cannot use the legacy path');
    const c6ids = (await get('loads', 'c6')).ids;
    await no(setDoc(doc(C.c6, 'loads', 'c6'), { ids: c6ids.slice(1) }), 'strict: over-cap courier cannot drop an active order');
    await A(db => updateDoc(doc(db, 'orders', c6ids[0]), { status: 'delivered' }));
    await ok(setDoc(doc(C.c6, 'loads', 'c6'), { ids: c6ids.slice(1) }), 'strict: over-cap list shrinks after a delivery');
    // positions: single list only
    const tL6 = (await get('orders', 'L6', 'private', 'track')).token;
    const pos = (u, tk, extra = 0) => updateDoc(doc(C[u], 'tracks', tk), { status: 'onway', pos: { lat: 32.08, lng: 34.78 }, posAt: now() + extra });
    await no(pos('c7', tL6), 'strict: courier with solo + another order gets no position');
    await A(db => updateDoc(doc(db, 'orders', 'L7'), { status: 'delivered' }));
    await ok(setDoc(doc(C.c7, 'loads', 'c7'), { ids: ['L6'] }), 'c7 prunes to the solo order');
    await ok(pos('c7', tL6), 'strict: single solo order gets a position');

    // ---------------- missing config / rollback ----------------
    await A(db => deleteDoc(doc(db, 'config', 'rollout')));
    await no(pos('c7', tL6, 30000), 'config deleted: treated as switch off (no public position)');
    await A(db => setDoc(doc(db, 'config', 'rollout'), { loadsStrict: true }));
    const off = await M.setStrict(store(), false);
    is(off.ok && (await store().strict()) === false, 'rollback: switch off');
    await no(pos('c7', tL6, 60000), 'rollback: public positions stop again');
    await ok(updateDoc(doc(C.c4, 'orders', 'o5'), { status: 'picked', pickedAt: now() }), 'rollback: deliveries continue (pickup by a multi-order courier)');
    // a list the rules cannot fully check blocks the switch
    await A(async db => { for (const x of ['z1', 'z2', 'z3', 'z4', 'z5', 'z6']) await mk(db, x, 'r1', 'taken', 'c8'); });
    await M.migrateLoads(store(), { apply: true });
    const tooLong = await M.setStrict(store(), true);
    is(!tooLong.ok && tooLong.flags.some(f => f.kind === 'too-long'), 'switch refused while a list is longer than the rules can check (manual handling)');
    console.log(`multi-delivery-rules.cjs: ${n} checks passed`);
  } finally { await env.cleanup(); }
})().catch(e => { console.error(e); process.exit(1); });
