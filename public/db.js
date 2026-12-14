// طبقة البيانات: كل التواصل مع Firebase موجود هون.
import { firebaseConfig, vapidKey } from './firebase-config.js';
import { orderGeohash, queryBounds, mergeById, validCoord, normalizeRadius } from './geo.js';
import { newToken, isToken, ttlHours, coarsen, publicState, POS_INTERVAL_MS } from './tracking.js';
const V = '10.12.2';
const SDK = n => import(`https://www.gstatic.com/firebasejs/${V}/firebase-${n}.js`);

export async function connect() {
  if (!firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('PASTE')) throw new Error('CONFIG');
  const { initializeApp } = await SDK('app');
  const A = await SDK('auth');
  const fs = await SDK('firestore');
  const localTest = ['localhost', '127.0.0.1'].includes(location.hostname);

const app = initializeApp(localTest
  ? { ...firebaseConfig, projectId: 'demo-dakka', apiKey: 'demo-key' }
  : firebaseConfig);

const auth = A.getAuth(app);

if (localTest) {
  A.connectAuthEmulator(auth, 'http://127.0.0.1:9099');
}
await A.setPersistence(auth, A.browserLocalPersistence);
  try { auth.languageCode = localStorage.getItem('shlihli-lang') || 'ar'; } catch (e) {}
  // ننتظر Firebase يعرف إذا في مستخدم مسجّل على هاد الجهاز؛ إذا لا، هوية مؤقتة لحد ما يعمل حساب
  let user = await new Promise(ok => { const u = A.onAuthStateChanged(auth, x => { u(); ok(x); }); });
  if (!user) user = (await A.signInAnonymously(auth)).user;
  const uid = () => auth.currentUser.uid;
  const acct = () => ({ isAnon: auth.currentUser.isAnonymous, email: auth.currentUser.email || '', verified: !!auth.currentUser.emailVerified });
  const db = fs.getFirestore(app);
  if (localTest) {
  fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
  const col = fs.collection(db, 'orders');
  const pub = id => fs.doc(db, 'orders', id);
  const priv = id => fs.doc(db, 'orders', id, 'private', 'contact');   // أرقام التلفون: بس لصاحب الطلب وللمرسل
  const secret = id => fs.doc(db, 'orders', id, 'secret', 'code');      // كود التسليم: بس لصاحب الطلب
  const docs = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
  const ratingCache = {};
  let role = null;
  // Live Tracking Link. Every tracking side effect is best effort: errors are swallowed so that
  // tracking can never block taking, picking up, confirming or cancelling a delivery.
  const trackPriv = id => fs.doc(db, 'orders', id, 'private', 'track');
  // Test-only pause point (local emulator pages only; never active on a real host).
  const testHook = localTest ? (n => (typeof window !== 'undefined' && window.__dakkaTestHook ? window.__dakkaTestHook(n) : undefined)) : () => undefined;
  const loadRef = () => fs.doc(db, 'loads', uid());   // the courier's active-order list (single-order location privacy)
  const MAX_ACTIVE = 3;
  const mineActive = (d, me) => d && d.courier === me && (d.status === 'taken' || d.status === 'picked');
  const trk = {}; // courier side: orderId -> { token, checkedAt, lastAt }
  // One lane for order-state writes and tracking writes on this client. Measured on the emulator: a tracking
  // write denied by the rules while an order write is in flight on the same Firestore stream made that order
  // write report PERMISSION_DENIED although the server had applied it. Running them one after another avoids
  // that; a tracking step gets at most TRACK_WAIT_MS before the lane moves on, so it can never hold up delivery.
  const TRACK_WAIT_MS = 4000;
  let lane = Promise.resolve();
  // The lane is released after TRACK_WAIT_MS even if a write is still pending (e.g. offline), so nothing queues forever.
  const serial = fn => { const r = lane.then(fn, fn); lane = Promise.race([r.then(() => {}, () => {}), new Promise(ok => setTimeout(ok, TRACK_WAIT_MS))]); return r; };
  const bounded = fn => serial(() => Promise.race([Promise.resolve().then(fn), new Promise(ok => setTimeout(ok, TRACK_WAIT_MS))]));
  const quiet = fn => bounded(fn).catch(e => console.warn('tracking (ignored):', e && e.code || e));
  async function trackToken(id) { const d = await fs.getDoc(trackPriv(id)); const t = d.exists() ? d.data().token : null; return isToken(t) ? t : null; }
  async function trackMirror(id, status) { // courier mirrors the real state; never publishes a position here
    const t = await trackToken(id); trk[id] = { ...(trk[id] || { lastAt: 0 }), token: t, checkedAt: Date.now() };
    if (t) await fs.updateDoc(fs.doc(db, 'tracks', t), { status, pos: null, posAt: null });
  }
  function revokeBatch(b, id, t) {
    b.update(fs.doc(db, 'trackKeys', t), { revoked: true });
    b.update(fs.doc(db, 'tracks', t), { status: 'ended', pos: null, posAt: null });
  }
  async function endTracking(id) { // owner, after delivery or cancellation
    const t = await trackToken(id); if (!t) return;
    const b = fs.writeBatch(db); revokeBatch(b, id, t); b.set(trackPriv(id), { token: null, expiresAt: null }); await b.commit();
  }

  return {
    get uid() { return uid(); },
    get account() { return acct(); },
    get role() { return role; },
    pushReady: false,
    // إنشاء حساب: بنربط الهوية المؤقتة بإيميل وكلمة سر (نفس الـ uid، فالطلبات القديمة بتضل)
    async signUp(email, pass, profile) {
      const cred = A.EmailAuthProvider.credential(email, pass);
      await A.linkWithCredential(auth.currentUser, cred);
      await fs.setDoc(fs.doc(db, 'users', uid()), { name: profile.name, phone: profile.phone, adult: !!profile.adult, role: profile.role, createdAt: Date.now() });
      await A.sendEmailVerification(auth.currentUser, { url: location.origin + '/' });
    },
    async signIn(email, pass) { await A.signInWithEmailAndPassword(auth, email, pass); },
    resetPass(email) { return A.sendPasswordResetEmail(auth, email, { url: location.origin + '/' }); },
    resendVerify() { return A.sendEmailVerification(auth.currentUser, { url: location.origin + '/' }); },
    // بعد ما يكبس على رابط التأكيد بالإيميل
    async refreshUser() { await auth.currentUser.reload(); await auth.currentUser.getIdToken(true); return acct(); },
    async signOut() {
  const currentUid = uid();

  if (acct().verified && role === 'drv') await fs.setDoc(
    fs.doc(db, 'online', currentUid),
    { at: 0, available: false },
    { merge: true }
  );

  await fs.deleteDoc(fs.doc(db, 'tokens', currentUid));

  await A.signOut(auth);
},
  
    async loadProfile() { const s = await fs.getDoc(fs.doc(db, 'users', uid())); const p = s.exists() ? s.data() : null; role = p?.role || null; return p; },
    async chooseRole(value, p) {
      if (!['rest','drv'].includes(value)) throw new Error('Invalid role');
      await fs.setDoc(fs.doc(db,'users',uid()), {name:p.name||'',phone:p.phone||'',adult:!!p.adult,role:value}, {merge:true});
      role=value;
    },
    saveProfile(p) { return fs.setDoc(fs.doc(db, 'users', uid()), { name: p.name, phone: p.phone, adult: !!p.adult }, { merge: true }); },
    // آخر 100 طلب (للطلبات المفتوحة)
    listen(onData, onErr) {
      if (!acct().verified || role !== 'drv') { onData([]); return () => {}; }
      const q = fs.query(col, fs.where('privacyVersion','==',2), fs.where('status','==','open'), fs.limit(100));
      return fs.onSnapshot(q, s => onData(docs(s), { mode: 'all', queries: 1, docs: s.size }), onErr);
    },
    // Nearby open orders (Geohash): one listener per geohash range, merged without duplicates.
    // Returns an unsubscribe function. Falls back to listen() (all open orders) when the centre or
    // radius is unusable, or when a query fails (e.g. the composite index is not deployed yet).
    // The result may include orders slightly outside the radius (cells are rectangles):
    // the caller filters by exact distance on fromGeo.
    listenNear(center, radiusKm, onData, onErr) {
      if (!acct().verified || role !== 'drv') { onData([], { mode: 'none', queries: 0, docs: 0 }); return () => {}; }
      const ranges = validCoord(center) && normalizeRadius(radiusKm) ? queryBounds(center, radiusKm) : [];
      if (!ranges.length) return this.listen(onData, onErr);
      const parts = ranges.map(() => null);
      let unsubs = [], fallback = null, stopped = false;
      const emit = () => {
        if (parts.some(p => p === null)) return; // wait until every range answered once
        const list = mergeById(parts.map(p => p.list));
        onData(list, { mode: 'near', queries: ranges.length, docs: parts.reduce((n, p) => n + p.size, 0), unique: list.length, truncated: parts.filter(p => p.size >= 100).length });
      };
      const fail = err => {
        if (stopped || fallback) return;
        console.warn('Nearby query failed, showing all open orders instead', err && err.code);
        unsubs.forEach(u => u()); unsubs = [];
        fallback = this.listen((list, meta) => onData(list, { ...meta, mode: 'all-fallback' }), onErr);
      };
      unsubs = ranges.map(([start, end], i) => fs.onSnapshot(
        fs.query(col, fs.where('privacyVersion', '==', 2), fs.where('status', '==', 'open'),
          fs.orderBy('geohash'), fs.startAt(start), fs.endAt(end), fs.limit(100)),
        s => { if (stopped || fallback) return; parts[i] = { list: docs(s), size: s.size }; emit(); },
        fail));
      return () => { stopped = true; unsubs.forEach(u => u()); if (fallback) fallback(); };
    },
    // طلباتي أنا: اللي بعتتها، واللي أخذتها كمرسل (للتاريخ والأرباح)
    listenMine(onData, onErr) {
      if (!acct().verified || !['rest','drv'].includes(role)) { onData([]); return () => {}; }
      return fs.onSnapshot(fs.query(col, fs.where(role === 'rest' ? 'by' : 'courier', '==', uid()), fs.limit(200)), s => onData(docs(s)), onErr);
    },
    // صاحب الطلب بينشر: الطلب العام + رقم تلفونه + كود تسليم سري، بخطوة وحدة
    async add(order, contact) {
      const ref = fs.doc(col);
      const b = fs.writeBatch(db);
      const {from,to,notes,fromGeo,toGeo,...summary} = order;
      const approx = fromGeo ? {lat: Math.round(fromGeo.lat*100)/100, lng: Math.round(fromGeo.lng*100)/100} : null;
      b.set(ref, {...summary, from:'',to:'',notes:'',fromGeo:approx,toGeo:null,privacyVersion:2,geohash:orderGeohash(approx)});
      b.set(priv(ref.id), {phone:contact.phone || '',courierPhone:'',from,to,notes,fromGeo,toGeo});
      const random = new Uint32Array(1); crypto.getRandomValues(random);
      b.set(secret(ref.id), {code:String(random[0]%10000).padStart(4,'0')});
      await b.commit();
      return { id: ref.id };
    },
    async contact(id) {
      const s = await fs.getDoc(priv(id));
      return s.exists() ? s.data() : {};
    },
    async code(id) {
      const s = await fs.getDoc(secret(id));
      return s.exists() ? s.data().code : '';
    },
    // أول مرسل بيقبل بياخد الطلب: Transaction بتضمن إنه ما يقدر مرسلين ياخدوا نفس الطلب
    // Returns true (accepted), false (no longer open) or 'full' (already MAX_ACTIVE active orders).
    take(id, profile) {
      return serial(() => this._take(id, profile)).then(ok => { if (ok === true) quiet(() => trackMirror(id, 'assigned')); return ok; });
    },
    _legacyTake(id, profile) {
      return fs.runTransaction(db, async t => {
        const snap = await t.get(pub(id));
        if (!snap.exists() || snap.data().status !== 'open') return false;
        t.update(pub(id), { status: 'taken', courier: uid(), courierName: profile.name || '', takenAt: Date.now() });
        t.update(priv(id), { courierPhone: profile.phone || '' });
        return true;
      });
    },
    // Acceptance also keeps loads/{uid} = the courier's active orders. The rules only allow a public or live
    // position while that list holds exactly one order, so customers never see a courier on the way to someone else.
    async _take(id, profile) {
      const me = uid();
      let cur = null;
      try { const l = await fs.getDoc(loadRef()); cur = l.exists() && Array.isArray(l.data().ids) ? l.data().ids : null; } catch (_) { cur = null; }
      let cand = cur || [];
      if (!cur) { // first list: start from every active order (accepted before the list existed)
        try { cand = (await fs.getDocs(fs.query(col, fs.where('courier', '==', me), fs.where('status', 'in', ['taken', 'picked'])))).docs.map(d => d.id); } catch (_) { cand = []; }
      }
      const active = [];
      for (const x of new Set(cand)) { if (x === id) continue; try { const d = await fs.getDoc(pub(x)); if (d.exists() && mineActive(d.data(), me)) active.push(x); } catch (_) {} }
      if (active.length >= MAX_ACTIVE) return 'full';
      // 1 -> several: the first order's public position goes away in the same transaction (no stale snapshot)
      let clear = null;
      if (active.length === 1) {
        let tk = null; try { tk = await trackToken(active[0]); } catch (_) {}
        if (tk) { let s = null; try { s = await fs.getDoc(fs.doc(db, 'tracks', tk)); } catch (_) {} // unreadable: ended or expired
          if (!s || (s.exists() && s.data().pos)) clear = { tk, status: 'onway' }; } // a position exists only while picked
      }
      await testHook('take:afterPreRead'); // test-only: lets the emulator test revoke a link exactly here
      const attempt = withClear => fs.runTransaction(db, async t => {
        const snap = await t.get(pub(id));
        if (!snap.exists() || snap.data().status !== 'open') return false;
        const keep = [];
        for (const x of active) { const d = await t.get(pub(x)); if (d.exists() && mineActive(d.data(), me)) keep.push(x); }
        t.update(pub(id), { status: 'taken', courier: me, courierName: profile.name || '', takenAt: Date.now() });
        t.update(priv(id), { courierPhone: profile.phone || '' });
        t.set(loadRef(), { ids: [...keep, id] });
        if (withClear && keep.length === 1) t.update(fs.doc(db, 'tracks', withClear.tk), { status: withClear.status, pos: null, posAt: null });
        return true;
      });
      try {
        try { return await attempt(clear); }
        catch (e) { if (clear && e && e.code === 'permission-denied') return await attempt(null); throw e; } // link revoked/ended meanwhile: nothing to clear
      } catch (e) {
        // Rules without the list (older deployment) or the transitional phase for a courier who has no list yet.
        // Never a bypass: after the rollout switch the rules refuse this path too.
        if (e && e.code === 'permission-denied' && !cur) return this._legacyTake(id, profile);
        throw e;
      }
    },
    // Verifies the courier's active-order list against the server's active orders and repairs it when it can:
    // removes finished orders, creates a missing list (legacy assignments) and adds missing active orders.
    // The check is a fresh server query AFTER any write: once a list exists the rules refuse every acceptance that
    // does not update it, so an order accepted elsewhere just before the write is always seen by that query.
    // Returns the verified list, or null when the list is missing, incomplete or could not be verified. Location
    // sharing treats null as unsafe (the rules enforce the same independently).
    async syncLoad() {
      if (role !== 'drv') return null;
      const me = uid();
      const activeNow = async () => (await fs.getDocs(fs.query(col, fs.where('courier', '==', me), fs.where('status', 'in', ['taken', 'picked'])))).docs.map(d => d.id);
      const readList = async () => { const l = await fs.getDoc(loadRef()); return l.exists() && Array.isArray(l.data().ids) && l.data().ids.every(x => typeof x === 'string') ? l.data().ids : null; };
      const same = (a, b) => !!a && a.length === b.length && b.every(x => a.includes(x));
      try {
        for (let round = 0; round < 2; round++) {
          const act = await activeNow(), cur = await readList();
          if (same(cur, act)) return cur;
          if (act.length > MAX_ACTIVE && !cur) return null;                 // legacy over-cap: only the admin migration writes it
          const next = cur ? [...cur.filter(x => act.includes(x)), ...act.filter(x => !cur.includes(x))] : act;
          await testHook('syncLoad:beforeWrite'); // test-only: lets the emulator test an acceptance racing this write
          await bounded(() => fs.setDoc(loadRef(), { ids: next }));
        }
        const act = await activeNow(), cur = await readList();
        return same(cur, act) ? cur : null;
      } catch (e) { console.warn('loads (unverified, no location sharing):', e && e.code || e); return null; }
    },
    // استلمت / وصّلت. "وصّلت" بتنقبل بس مع كود التسليم الصح (السيرفر بيفحص)
    // استلمت / وصّلت (بدون كود: المرسل بيبلّغ إذا في مشكلة)
    async step(id, status, code) {
      if (status === 'requestDelivery') { const r = await serial(() => fs.updateDoc(pub(id), { deliveryRequestedAt: Date.now() })); quiet(() => trackMirror(id, 'onway')); return r; }
      if (status === 'delivered') { const r = await serial(() => fs.updateDoc(pub(id), { status: 'delivered', deliveredAt: Date.now() })); quiet(() => endTracking(id)); return r; }
      if (status !== 'picked') throw new Error('Invalid status');
      const r = await serial(() => fs.updateDoc(pub(id), { status, [status + 'At']: Date.now() }));
      quiet(() => trackMirror(id, 'onway'));
      return r;
    },
    // ---- Live Tracking Link (owner) ----
    async trackLink(id) { const d = await fs.getDoc(trackPriv(id)); return d.exists() && isToken(d.data().token) ? d.data() : null; },
    // Creates a link, or atomically replaces the current one (old token revoked and ended in the same batch).
    async createTrackLink(id, orderStatus, hours) {
      const cur = await this.trackLink(id);
      const token = newToken(), expiresAt = Date.now() + ttlHours(hours) * 3600000;
      const b = fs.writeBatch(db);
      if (cur) revokeBatch(b, id, cur.token);
      b.set(fs.doc(db, 'trackKeys', token), { orderId: id, by: uid(), revoked: false, createdAt: Date.now() });
      b.set(fs.doc(db, 'tracks', token), { status: publicState(orderStatus), pos: null, posAt: null, expiresAt });
      b.set(trackPriv(id), { token, expiresAt });
      await serial(() => b.commit());
      return { token, expiresAt };
    },
    async revokeTrackLink(id) {
      const cur = await this.trackLink(id); if (!cur) return;
      const b = fs.writeBatch(db); revokeBatch(b, id, cur.token); b.set(trackPriv(id), { token: null, expiresAt: null }); await serial(() => b.commit());
    },
    // ---- Live Tracking Link (courier): approximate position while picked, at most every 30 s ----
    async shareTrack(id, lat, lng) {
      try {
        if (role !== 'drv') return;
        const s = trk[id] || (trk[id] = { token: null, checkedAt: 0, lastAt: 0 }), now = Date.now();
        if (now - s.lastAt < POS_INTERVAL_MS) return;
        if (now - s.checkedAt > 120000) { s.checkedAt = now; s.token = await trackToken(id); } // picks up links created or rotated later
        const pos = coarsen({ lat, lng });
        if (!s.token || !pos) return;
        s.lastAt = now;
        await bounded(() => fs.updateDoc(fs.doc(db, 'tracks', s.token), { status: 'onway', pos, posAt: now }));
      } catch (e) { const s = trk[id]; if (s) s.checkedAt = Date.now() - 90000; console.warn('tracking (ignored):', e && e.code || e); }
    },
    // صاحب الطلب بيقيّم المرسل مرة وحدة بعد التسليم
    rate(id, courier, stars) {
      const cref = fs.doc(db, 'couriers', courier);
      return fs.runTransaction(db, async t => {
        const c = await t.get(cref);
        const prev = c.exists() ? c.data() : { sum: 0, count: 0 };
        t.update(pub(id), { rating: stars, ratedAt: Date.now() });
        t.set(cref, { sum: prev.sum + stars, count: prev.count + 1, lastOrder: id });
        delete ratingCache[courier];
      });
    },
    async rating(courier) {
      if (ratingCache[courier]) return ratingCache[courier];
      const s = await fs.getDoc(fs.doc(db, 'couriers', courier));
      const r = s.exists() && s.data().count ? { avg: s.data().sum / s.data().count, count: s.data().count } : { avg: 0, count: 0 };
      ratingCache[courier] = r;
      return r;
    },
    listenRating(courier, callback) {
  return fs.onSnapshot(
    fs.doc(db, 'couriers', courier),
    s => {
      const r = s.exists() && s.data().count
        ? {
            avg: s.data().sum / s.data().count,
            count: s.data().count
          }
        : { avg: 0, count: 0 };

      ratingCache[courier] = r;
      callback(r);
    },
    err => console.error(err)
  );
},
    // المرسل بيقيّم صاحب الطلب
    rateSender(id, sender, stars) {
      const sref = fs.doc(db, 'senders', sender);
      return fs.runTransaction(db, async t => {
        const c = await t.get(sref);
        const prev = c.exists() ? c.data() : { sum: 0, count: 0 };
        t.update(pub(id), { courierRating: stars });
        t.set(sref, { sum: prev.sum + stars, count: prev.count + 1, lastOrder: id });
        delete ratingCache['s:' + sender];
      });
    },
    async senderRating(sender) {
      const k = 's:' + sender;
      if (ratingCache[k]) return ratingCache[k];
      const s = await fs.getDoc(fs.doc(db, 'senders', sender));
      const r = s.exists() && s.data().count ? { avg: s.data().sum / s.data().count, count: s.data().count } : { avg: 0, count: 0 };
      ratingCache[k] = r; return r;
    },
    // صاحب الطلب بيلغي طلبه (قبل الاستلام)
    async cancel(id, reason) { const r = await serial(() => fs.updateDoc(pub(id), { status: 'cancelled', cancelReason: String(reason || '').slice(0, 200), cancelledAt: Date.now() })); quiet(() => endTracking(id)); return r; },
    // شات بين صاحب الطلب والمرسل
    listenChat(id, onData) {
      const q = fs.query(fs.collection(db, 'orders', id, 'msgs'), fs.orderBy('at', 'asc'), fs.limit(200));
      return fs.onSnapshot(q, s => onData(docs(s)), () => onData([]));
    },
    sendChat(id, text, name) {
      return fs.addDoc(fs.collection(db, 'orders', id, 'msgs'), { from: uid(), name: name || '', text: String(text).slice(0, 500), at: Date.now() });
    },
    // إبلاغ عن طلب أو مستخدم
    report(orderId, reason) {
      return fs.addDoc(fs.collection(db, 'reports'), { by: uid(), orderId, reason: String(reason).slice(0, 500), at: Date.now() });
    },
    // المرسل بيعلن إنه متاح هلأ (كل دقيقة)
    async ping(pos) {
      if (!acct().verified || role !== 'drv') return;
      await fs.setDoc(fs.doc(db,'tokens',uid()), {pos:pos||null}, {merge:true}).catch(()=>{});
      return fs.setDoc(fs.doc(db, 'online', uid()), {
       at: Date.now(),
       available: true
  }).catch(() => {});
},
    // المرسل بيطفّي حالة متاح
    async offline() {
      if (!acct().verified || role !== 'drv') return;
      await fs.setDoc(fs.doc(db,'tokens',uid()), {pos:null}, {merge:true}).catch(()=>{});
      return fs.setDoc(fs.doc(db, 'online', uid()), {
        at: 0,
        available: false
  }).catch(() => {});
},
    // قديش مرسل كان فاتح التطبيق بآخر دقيقتين
    async onlineCount() {
      const q = fs.query(fs.collection(db, 'online'), fs.where('at', '>', Date.now() - 120000));
      const r = await fs.getCountFromServer(q); return r.data().count;
    },
    // موقع المرسل المباشر لطلب معيّن (بيشوفه بس صاحب الطلب والمرسل)
    setLive(id, lat, lng) { return fs.setDoc(fs.doc(db, 'orders', id, 'live', 'pos'), { lat, lng, at: Date.now() }).catch(() => {}); },
    listenLive(id, onData) { return fs.onSnapshot(fs.doc(db, 'orders', id, 'live', 'pos'), s => onData(s.exists() ? s.data() : null), () => onData(null)); },
    // هل الإدارة حظرت هاد المستخدم؟
    async isBlocked() {
      try { const s = await fs.getDoc(fs.doc(db, 'blocked', uid())); return s.exists(); } catch (e) { return false; }
    },
    async del() { throw new Error('Deletion requires controlled maintenance'); },
    async enablePush() { return 'unsupported'; },
    async disablePush() {
      await fs.deleteDoc(fs.doc(db, 'tokens', uid()));
    }
  };
}