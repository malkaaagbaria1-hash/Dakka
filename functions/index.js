
 // إشعارات Dakka: بتوصل حتى لو التطبيق مسكّر
const { onDocumentCreated, onDocumentUpdated } = require('firebase-functions/v2/firestore');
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

// عرض المناطق العامة فقط دون العناوين الدقيقة
const route = (o, l) => {
  const unknown = {
    ar: 'المنطقة غير محددة',
    he: 'אזור לא ידוע',
    en: 'Area unavailable'
  }[l] || 'المنطقة غير محددة';

  return `${o.fromArea || unknown} ← ${o.toArea || unknown}`;
};

// عرض الاسم التجاري فقط للمطاعم والمتاجر
const businessLabel = o => {
  if (
    !['restaurant', 'shop'].includes(o.senderType) ||
    typeof o.businessName !== 'string' ||
    !o.businessName.trim()
  ) {
    return '';
  }

  const name = o.businessName
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 60);

  const icon = o.senderType === 'restaurant' ? '🍔' : '🏪';

  return `${icon} ${name}`;
};

const notificationBody = (o, l) => [
  businessLabel(o),
  `📍 ${route(o, l)}`,
  `⏰ ${tx(l).at} ${o.time || ''}`
].filter(Boolean).join('\n');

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

// طلب جديد: إرسال إشعارات للسائقين المتاحين للعمل
exports.notifyCouriers = onDocumentCreated(
  { document: 'orders/{id}', region: REGION },
  async event => {
    const o = event.data && event.data.data();

    if (!o || o.status !== 'open') return;

    const db = getFirestore();

    // السائقون الذين اختاروا بدء العمل
    const onlineSnap = await db.collection('online')
      .where('available', '==', true)
      .get();

    const availableIds = new Set(
      onlineSnap.docs.map(d => d.id)
    );

    // حسابات السائقين المفعّلين للإشعارات
    const snap = await db.collection('tokens')
      .where('courier', '==', true)
      .get();

    const items = snap.docs
      .filter(d => d.id !== o.by && availableIds.has(d.id))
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
        body: notificationBody(o, l)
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
    if (t) await send(db, [t], l => ({ title: tx(l)[b.status], body: route(b, l) }), `/?o=${id}`, id);
  } else if (b.status === 'cancelled' && a.courier) {
    const t = await tokenOf(db, a.courier);
    if (t) await send(db, [t], l => ({ title: tx(l).cancelled, body: route(b, l) }), `/?role=drv`, id);
  }
});

// التحقق من كود التسليم على السيرفر
exports.deliverOrder = onCall({ region: REGION }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Please sign in.');
  }

  if (request.auth.token.email_verified !== true) {
    throw new HttpsError('permission-denied', 'Please verify your email.');
  }

  const id = request.data?.id;
  const code = String(request.data?.code ?? '');

  if (
    typeof id !== 'string' ||
    !id.trim() ||
    id.includes('/') ||
    id === '.' ||
    id === '..' ||
    Buffer.byteLength(id, 'utf8') > 1500 ||
    /^__.*__$/.test(id) ||
    !/^\d{4}$/.test(code)
  ) {
    throw new HttpsError('invalid-argument', 'Invalid order or code.');
  }

  const db = getFirestore();
  const ref = db.collection('orders').doc(id);
  const secretRef = ref.collection('secret').doc('code');
  const attemptsRef = ref.collection('secret').doc('attempts');
    return db.runTransaction(async (t) => {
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

    t.update(ref, {
      status: 'delivered',
      deliveredAt: Date.now()
    });

    return { success: true };
  });
});
