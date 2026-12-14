// Live Tracking Link helpers. Pure functions: no Firebase, no DOM. Shared by the app,
// the public tracking page (track.html) and the Node tests.

export const TOKEN_BYTES = 16;                 // 128 bits of entropy
export const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/; // base64url without padding (same check as firestore.rules)
export const DEFAULT_TTL_H = 6;
export const MAX_TTL_H = 24;
export const GRID_DEG = 0.002;                 // ~200 m (latitude); same grid enforced by firestore.rules
export const POS_INTERVAL_MS = 30000;          // courier publishes at most every 30 s (rules: >= 25 s)
export const STALE_MS = 3 * 60000;             // page hides a position older than 3 min
export const PUBLIC_STATES = ['waiting', 'assigned', 'onway', 'ended'];

/** New unguessable token: 16 random bytes -> 22 base64url characters. */
export function newToken(cryptoObj = globalThis.crypto) {
  const b = new Uint8Array(TOKEN_BYTES);
  cryptoObj.getRandomValues(b);
  let bin = '';
  for (const x of b) bin += String.fromCharCode(x);
  const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(b).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const isToken = t => typeof t === 'string' && TOKEN_RE.test(t);

/** Clamp a requested lifetime (hours) to (0, 24]; invalid -> default 6 h. */
export function ttlHours(h) {
  const n = Number(h);
  return Number.isFinite(n) && n > 0 ? Math.min(MAX_TTL_H, n) : DEFAULT_TTL_H;
}

/**
 * Snap a coordinate to the 0.002° grid (~200 m). Returns null for invalid input.
 * Values are rounded to 3 decimals so that rules can check lat*500 is (almost) an integer.
 */
export function coarsen(p) {
  if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
  const snap = v => Math.round(Math.round(v / GRID_DEG) * GRID_DEG * 1000) / 1000;
  return { lat: snap(p.lat), lng: snap(p.lng) };
}

/** True if v lies on the grid (mirror of the rules check). */
export const onGrid = v => Number.isFinite(v) && Math.abs(v * 500 - Math.round(v * 500)) < 1e-6;

/** Public status mirror for an order status (what the customer may see). */
export function publicState(orderStatus) {
  return { open: 'waiting', taken: 'assigned', picked: 'onway' }[orderStatus] || 'ended';
}

/** Tracking link. The token is in the URL fragment, which browsers never send to servers or in Referer. */
export function buildLink(origin, token, lang) {
  if (!isToken(token)) throw new Error('Invalid token');
  const l = ['he', 'ar', 'en'].includes(lang) ? lang : 'he';
  return `${String(origin).replace(/\/+$/, '')}/track.html#t=${token}&l=${l}`;
}

/** Parse the fragment of a tracking URL. Never throws. */
export function parseFragment(hash) {
  const p = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const t = p.get('t'), l = p.get('l');
  return { token: isToken(t) ? t : null, lang: ['he', 'ar', 'en'].includes(l) ? l : null };
}

/**
 * What the public page should show for a snapshot. Never exposes a position unless the
 * document says "onway", the position is on the grid, fresh, and the link is not expired.
 *  doc: tracks/{token} data or null; err: Firestore error or null.
 */
export function viewState(doc, now, err) {
  if (err) return { kind: 'unavailable', pos: null };                 // denied, revoked, expired, ended or not found: same answer
  if (!doc) return { kind: 'unavailable', pos: null };
  if (!Number.isFinite(doc.expiresAt) || doc.expiresAt <= now) return { kind: 'unavailable', pos: null };
  if (!PUBLIC_STATES.includes(doc.status) || doc.status === 'ended') return { kind: 'ended', pos: null };
  if (doc.status !== 'onway') return { kind: doc.status, pos: null };
  const p = doc.pos;
  const fresh = Number.isFinite(doc.posAt) && now - doc.posAt <= STALE_MS && doc.posAt <= now + 60000;
  if (!p || !onGrid(p.lat) || !onGrid(p.lng) || !fresh) return { kind: 'onway', pos: null, stale: !!p };
  return { kind: 'onway', pos: { lat: p.lat, lng: p.lng }, posAt: doc.posAt };
}

// UI strings of the public page (he/ar/en). Checked by tests/i18n.test.cjs.
export const STRINGS = {
  he: { title: 'מעקב משלוח', loading: 'טוען…', unavailable: 'הקישור אינו זמין', unavailableHint: 'ייתכן שפג תוקפו, שהוא בוטל או שהמשלוח הסתיים.', waiting: 'מחפשים שליח למשלוח שלך', assigned: 'שליח בדרך לאיסוף המשלוח', onway: 'השליח בדרך אליך', ended: 'המעקב הסתיים', endedHint: 'המשלוח נמסר או בוטל.', approx: 'מיקום משוער (כ־200 מ׳)', updated: 'עודכן לפני {n} דק׳', updatedNow: 'עודכן עכשיו', noPos: 'המיקום יוצג כשהשליח בדרך אליך', stalePos: 'המיקום אינו זמין כרגע', privacy: 'המיקום מוצג רק בזמן שהשליח בדרך אליך ובקירוב של כ־200 מ׳.', expires: 'הקישור בתוקף עד {t}' },
  ar: { title: 'تتبع الطلب', loading: 'جارٍ التحميل…', unavailable: 'الرابط غير متاح', unavailableHint: 'ربما انتهت صلاحيته أو أُلغي أو انتهى التوصيل.', waiting: 'نبحث عن مرسل لطلبك', assigned: 'المرسل في الطريق لاستلام الطلب', onway: 'المرسل في الطريق إليك', ended: 'انتهى التتبع', endedHint: 'تم تسليم الطلب أو إلغاؤه.', approx: 'موقع تقريبي (نحو 200 م)', updated: 'آخر تحديث قبل {n} د', updatedNow: 'تم التحديث الآن', noPos: 'سيظهر الموقع عندما يكون المرسل في الطريق إليك', stalePos: 'الموقع غير متاح حاليًا', privacy: 'يظهر الموقع فقط أثناء توجّه المرسل إليك وبتقريب نحو 200 م.', expires: 'الرابط صالح حتى {t}' },
  en: { title: 'Delivery tracking', loading: 'Loading…', unavailable: 'This link is not available', unavailableHint: 'It may have expired, been revoked, or the delivery has ended.', waiting: 'Looking for a courier for your delivery', assigned: 'A courier is on the way to pick up your delivery', onway: 'Your courier is on the way to you', ended: 'Tracking has ended', endedHint: 'The delivery was completed or cancelled.', approx: 'Approximate location (about 200 m)', updated: 'Updated {n} min ago', updatedNow: 'Updated just now', noPos: 'The location appears when the courier is on the way to you', stalePos: 'Location is not available right now', privacy: 'The location is shown only while the courier is on the way to you, rounded to about 200 m.', expires: 'Link valid until {t}' },
};
