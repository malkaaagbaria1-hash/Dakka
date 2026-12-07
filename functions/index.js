// إشعارات Dakka: بتوصل حتى لو التطبيق مسكّر
const { onDocumentCreated, onDocumentUpdated, onDocumentDeleted } = require('firebase-functions/v2/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
initializeApp();
const REGION = 'europe-west1';

const TXT = {
  ar: { newT: p => `🛵 طلب توصيل جديد · ₪${p}`, at: 'الساعة', taken: '🛵 قبل أحد المرسلين طلبك!', picked: '📦 استلم المرسل الطلب وهو في الطريق', delivered: '✅ تم تسليم طلبك!', cancelled: '❌ ألغى صاحب الطلب الطلب' },
  he: { newT: p => `🛵 משלוח חדש · ₪${p}`, at: 'בשעה', taken: '🛵 שליח קיבל את ההזמנה שלך!', picked: '📦 השליח אסף את ההזמנה והוא בדרך', delivered: '✅ ההזמנה נמסרה!', cancelled: '❌ המזמין ביטל את המשלוח' },
  en: { newT: p => `🛵 New delivery · ₪${p}`, at: 'at', taken: '🛵 A courier accepted your order!', picked: '📦 Your order was picked up', delivered: '✅ Your order was delivered!', cancelled: '❌ The sender cancelled the delivery' }
};
const tx = l => TXT[l] || TXT.ar;
const route = o => `${o.rest ? o.rest + ': ' : ''}${o.from} ← ${o.to}`;

async function send(db, items, build, link, orderId) {
  link = new URL(link, 'https://dakka-app.web.app').href;
  
  const blocked = await db.collection('blocked').get();
  const blockedIds = new Set(blocked.docs.map(d => d.id));
  items = items.filter(x => !blockedIds.has(x.uid));
  
  for (let i = 0; i < items.length; i += 500) {
    const chunk = items.slice(i, i + 500);
    const res = await getMessaging().sendEach(chunk.map(x => ({
      token: x.token,
      notification: build(x.lang),
      data: { orderId },
      webpush: { fcmOptions: { link }, notification: { icon: '/icon-192.png', badge: '/icon-192.png', tag: orderId, renotify: true } }
    })));
    // نظّف التوكنات اللي ما عادت شغالة
    await Promise.all(res.responses.map((r, k) => !r.success && /registration-token-not-registered|invalid-registration-token/.test((r.error && r.error.code) || '')
      ? db.runTransaction(async t => {
    const ref = db.collection('tokens').doc(chunk[k].uid);
    const snap = await t.get(ref);

    if (snap.exists && snap.get('token') === chunk[k].token) {
      t.delete(ref);
    }
  }) : null));
  }
}
async function tokenOf(db, uid) {
  if (!uid) return null;
  const d = await db.collection('tokens').doc(uid).get();
  return d.exists && d.get('token') ? { uid, token: d.get('token'), lang: d.get('lang') || 'ar' } : null;
}

// طلب جديد: إرسال إشعارات لكل المرسلين
exports.notifyCouriers = onDocumentCreated(
  { document: 'orders/{id}', region: REGION },
  async event => {
    const o = event.data && event.data.data();

    if (!o || o.status !== 'open' || o.privacyVersion !== 2 || !o.fromGeo) return;

    const db = getFirestore();

    // لكل المرسلين اللي فعّلوا الإشعارات، حتى اللي نسيوا يكبسوا "ابدأ العمل"
    const snap = await db.collection('tokens')
      .where('courier', '==', true)
      .get();

    const online = await db.collection('online').where('at','>',Date.now()-120000).get();
    const active = new Set(online.docs.filter(d=>d.get('available')===true && d.get('at')<=Date.now()+30000).map(d=>d.id));
    const nearby = p => { if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return false;
      const rad = Math.PI/180, a = Math.sin((p.lat-o.fromGeo.lat)*rad/2)**2 + Math.cos(p.lat*rad)*Math.cos(o.fromGeo.lat*rad)*Math.sin((p.lng-o.fromGeo.lng)*rad/2)**2;
      return 6371*2*Math.asin(Math.sqrt(Math.min(1,a))) <= 15; };
    const eligible = await Promise.all(snap.docs.map(async d => (await db.collection('users').doc(d.id).get()).get('role') === 'drv' && !(await db.collection('blocked').doc(d.id).get()).exists));
    const items = snap.docs.filter((d,i)=>eligible[i])
      .filter(d => d.id !== o.by && active.has(d.id) && nearby(d.get('pos')))
      .map(d => ({
        uid: d.id,
        token: d.get('token'),
        lang: d.get('lang') || 'ar'
      }))
      .filter(x => x.token);

    if (!items.length) return;

    const id = event.params.id;

    await send(
      db,
      items,
      l => ({
        title: tx(l).newT(o.price),
        body: `${tx(l).at} ${o.time}`
      }),
      `/?role=drv&o=${id}`,
      id
    );
  }
);
// تغيّر حالة الطلب: لصاحب الطلب (قبول، استلام، تسليم) وللمرسل (إلغاء)
exports.notifyStatus = onDocumentUpdated({ document: 'orders/{id}', region: REGION }, async event => {
  const a = event.data.before.data(), b = event.data.after.data();
  if (!a || !b || a.status === b.status) return;
  const db = getFirestore(), id = event.params.id;
  if (['taken', 'picked', 'delivered'].includes(b.status)) {
    const t = await tokenOf(db, b.by);
    if (t) await send(db, [t], l => ({ title: tx(l)[b.status], body: route(b) }), `/?o=${id}`, id);
  } else if (b.status === 'cancelled' && a.courier) {
    await db.collection('orders').doc(id).collection('live').doc('pos').delete();
    const t = await tokenOf(db, a.courier);
    if (t) await send(db, [t], l => ({ title: tx(l).cancelled, body: route(b) + (b.cancelReason ? ' · ' + b.cancelReason : '') }), `/?role=drv`, id);
  }
});

// التحقق من كود التسليم على السيرفر
exports.deliverOrder = onCall({ region: REGION }, async (request) => {
  if (!request.auth || request.auth.token.email_verified !== true) {
    throw new HttpsError('unauthenticated', 'Please sign in.');
  }

  const id = request.data?.id;
  const code = String(request.data?.code ?? '');

  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id) || !/^\d{4}$/.test(code)) {
    throw new HttpsError('invalid-argument', 'Invalid order or code.');
  }

  const db = getFirestore();
  const ref = db.collection('orders').doc(id);
  const secretRef = ref.collection('secret').doc('code');
  const attemptsRef = ref.collection('secret').doc('attempts');
    return db.runTransaction(async (t) => {
    const roleSnap = await t.get(db.collection('users').doc(request.auth.uid));
    if (roleSnap.get('role') !== 'drv') throw new HttpsError('permission-denied','Courier account required.');
    const orderSnap = await t.get(ref);
    const secretSnap = await t.get(secretRef);
    const attemptsSnap = await t.get(attemptsRef);
      
      const blockedSnap = await t.get(
  db.collection('blocked').doc(request.auth.uid)
);

if (blockedSnap.exists) {
  throw new HttpsError('permission-denied', 'Account is blocked.');
}
      

    if (!orderSnap.exists || !secretSnap.exists) {
      throw new HttpsError('not-found', 'Order not found.');
    }

    const order = orderSnap.data();

    if (order.courier !== request.auth.uid) {
      throw new HttpsError('permission-denied', 'Not your order.');
    }

    if (order.status !== 'picked') {
      throw new HttpsError('failed-precondition', 'Order is not ready.');
    }
      
const attempts = attemptsSnap.exists ? attemptsSnap.data().count || 0 : 0;
if (attempts >= 5) {
  throw new HttpsError('resource-exhausted', 'Too many attempts.');
}

   if (secretSnap.get('code') !== code) {
  t.set(attemptsRef, { count: attempts + 1 });
  return { success: false, reason: 'incorrect-code' };
}

    t.delete(ref.collection('live').doc('pos'));
    t.update(ref, {
      status: 'delivered',
      deliveredAt: Date.now()
    });

    return { success: true };
  });
});

// Firestore does not automatically delete subcollections.
exports.cleanupOrder = onDocumentDeleted({document:'orders/{id}',region:REGION,retry:true}, async event=>{
  const db=getFirestore(); const ref=db.collection('orders').doc(event.params.id);
  if ((await ref.get()).exists) return;
  await db.recursiveDelete(ref);
});

// Dakka - Payment system
exports.initializePayment = require("./payments").initializePayment;
exports.confirmCashPayment = require("./payments").confirmCashPayment;