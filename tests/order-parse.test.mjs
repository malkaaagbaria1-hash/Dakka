// Safety tests for the free, in-browser order-message parser (public/order-parse.js).
// Run: node --test tests/order-parse.test.mjs   (also part of `npm test`)
// All messages here are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalize, parseOrderMessage, planApply, FIELDS, LIMITS } from '../public/order-parse.js';

const NOW = new Date(2026, 11, 14, 15, 0); // Monday 2026-12-14 15:00 local
const P = (s) => parseOrderMessage(s, { now: NOW }).fields;

test('normalize: Arabic-Indic / Persian digits, diacritics, bidi marks, tatweel', () => {
  assert.equal(normalize('٠٥٢١٢٣٤٥٦٧'), '0521234567');
  assert.equal(normalize('۰۵۲'), '052');
  assert.equal(normalize('مَرْحَبًا'), 'مرحبا');
  assert.equal(normalize('a‏b‫c⁦d'), 'abcd');
  assert.equal(normalize('شـــيكل'), 'شيكل');
  assert.equal(normalize(null), '');
});

test('never throws on empty, null, non-string or huge input; stays fast', () => {
  for (const x of [null, undefined, '', '   ', 42, {}, [], '\u0000']) {
    const r = parseOrderMessage(x, { now: NOW });
    for (const f of FIELDS) assert.ok(r.fields[f] && 'level' in r.fields[f]);
  }
  const huge = ('לרחוב הרצל 5 ב-18:00 מחיר 30 ש"ח 0521234567 ').repeat(3000); // > 100k chars
  const t0 = performance.now(); parseOrderMessage(huge, { now: NOW });
  assert.ok(performance.now() - t0 < 2000, 'huge input must not hang');
});

test('fuzz: random mixed-script input never throws and never backtracks badly', () => {
  const alpha = 'אבגדהוזחטיכלמנסעפצקרשת ابتثجحخدذرسشصضطظعغفقكلمنهوي abcdefghij 0123456789٠١٢٣ :/-.,،₪"\'()+\n'.split('');
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  let worst = 0;
  for (let i = 0; i < 400; i++) {
    let s = ''; const n = 1 + Math.floor(rnd() * 400);
    for (let j = 0; j < n; j++) s += alpha[Math.floor(rnd() * alpha.length)];
    const t0 = performance.now(); parseOrderMessage(s, { now: NOW }); worst = Math.max(worst, performance.now() - t0);
  }
  assert.ok(worst < 250, `worst case ${worst.toFixed(1)} ms`);
});

test('phone: unique valid number is filled; Arabic-Indic and +972 forms', () => {
  assert.equal(P('טלפון 052-123-4567').phone.value, '0521234567');
  assert.equal(P('رقم الزبون ٠٥٤٧٦٥٤٣٢١').phone.value, '0547654321');
  assert.equal(P('call +972 50 111 2233').phone.value, '0501112233');
});

test('phone: two different numbers are ambiguous, never guessed', () => {
  const r = P('phone 0521111111 or 0532222222');
  assert.equal(r.phone.level, 'none'); assert.equal(r.phone.value, null);
  assert.deepEqual([...r.phone.candidates].sort(), ['0521111111', '0532222222']);
});

test('phone: invalid digit run is not filled', () => {
  const r = P('טלפון 12345');
  assert.notEqual(r.phone.level, 'high');
});

test('money: amount with currency but no role is ambiguous', () => {
  const r = P('Deliver to 12 Herzl St, 40 NIS');
  assert.notEqual(r.price.level, 'high'); assert.notEqual(r.cash.level, 'high');
});

test('money: decimal cash and out-of-range values are not filled', () => {
  assert.notEqual(P('לגבות 99.5 ש"ח').cash.level, 'high');
  assert.notEqual(P('price 5000 NIS').price.level, 'high');
  assert.notEqual(P('collect 9000 NIS').cash.level, 'high');
});

test('money: explicit roles are separated (price vs cash)', () => {
  const r = P('מחיר משלוח 30 ש"ח, לגבות מהלקוח 120 ש"ח');
  assert.equal(r.price.value, 30); assert.equal(r.cash.value, 120);
  const a = P('أجرة التوصيل ٢٥ شيكل وتحصيل ١٥٠');
  assert.equal(a.price.value, 25); assert.equal(a.cash.value, 150);
});

test('money: values stay within LIMITS when filled', () => {
  for (const s of ['price 1 NIS', 'price 2000 NIS', 'cash 0', 'collect 5000 NIS']) {
    const r = P(s);
    if (r.price.level === 'high') assert.ok(r.price.value >= LIMITS.price[0] && r.price.value <= LIMITS.price[1]);
    if (r.cash.level === 'high') assert.ok(r.cash.value >= LIMITS.cash[0] && r.cash.value <= LIMITS.cash[1]);
  }
});

test('time: bare "at 7" without period is not filled; HH:MM is', () => {
  assert.notEqual(P('pickup at 7').time.level, 'high');
  assert.equal(P('pickup at 18:30').time.value, '18:30');
  assert.equal(P('בשעה 7 בערב').time.value, '19:00');
});

test('day: weekday equal to today is not guessed (this week vs next week)', () => {
  const r = P('deliver on Monday at 18:00');
  assert.equal(r.day.level, 'none'); assert.equal(r.day.reason, 'weekday-is-today');
  assert.equal(P('מחר ב-12:00').day.value, '2026-12-15');
});

test('address: number inside "at 3 Allenby" is not read as a time', () => {
  const r = P('to 3 Allenby St');
  assert.notEqual(r.time.level, 'high');
});

test('address: pickup equal to drop-off is not filled', () => {
  const r = P('from Herzl 5 to Herzl 5');
  assert.notEqual(r.from.level, 'high'); assert.notEqual(r.to.level, 'high');
});

test('output formats: ISO day, HH:MM time, integer money, digits-only phone', () => {
  const r = P('מרחוב הרצל 10 לרחוב ויצמן 4, מחר ב-14:05, מחיר 35 ש"ח, טלפון 0521234567');
  if (r.day.value) assert.match(r.day.value, /^\d{4}-\d{2}-\d{2}$/);
  if (r.time.value) assert.match(r.time.value, /^\d{2}:\d{2}$/);
  if (r.price.value != null) assert.ok(Number.isInteger(r.price.value));
  if (r.phone.value) assert.match(r.phone.value, /^0\d{8,9}$/);
  for (const f of FIELDS) assert.ok(['high', 'low', 'none'].includes(r[f].level));
});

test('planApply: fill only empty fields; conflict needs confirmation; same; suggest', () => {
  const res = { fields: Object.fromEntries(FIELDS.map(f => [f, { value: null, level: 'none', score: 0, reason: '', candidates: [] }])) };
  res.fields.price = { value: 30, level: 'high', score: .9, reason: 'k', candidates: [] };
  res.fields.phone = { value: '0521234567', level: 'high', score: .9, reason: 'k', candidates: [] };
  res.fields.to = { value: 'חיפה', level: 'low', score: .4, reason: 'k', candidates: [] };
  res.fields.cash = { value: null, level: 'none', score: 0, reason: 'x', candidates: [100, 200] };
  res.fields.time = { value: '18:00', level: 'high', score: .9, reason: 'k', candidates: [] };
  const p = planApply(res, { price: '', phone: '0500000000', time: '18:00', to: '' });
  assert.equal(p.price.action, 'fill');
  assert.equal(p.phone.action, 'conflict'); assert.equal(p.phone.current, '0500000000');
  assert.equal(p.time.action, 'same');
  assert.equal(p.to.action, 'suggest');
  assert.equal(p.cash.action, 'ambiguous');
  assert.equal(p.from.action, 'none');
});

test('planApply: low or none values are never planned as fill', () => {
  for (const s of ['to Haifa', 'at 7', 'phone 0521111111 0532222222', '40 NIS', 'deliver Monday']) {
    const r = parseOrderMessage(s, { now: NOW }); const p = planApply(r, {});
    for (const f of FIELDS) if (p[f].action === 'fill') assert.equal(r.fields[f].level, 'high', `${s} → ${f}`);
  }
});

test('privacy: the parser module has no network, storage or logging calls', () => {
  const src = readFileSync(new URL('../public/order-parse.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'localStorage', 'sessionStorage', 'indexedDB', 'sendBeacon', 'console.', 'import(', 'WebSocket', 'navigator.', 'document.', 'window.'])
    assert.ok(!src.includes(bad), `order-parse.js must not use ${bad}`);
  assert.ok(!/^\s*import\s/m.test(src), 'order-parse.js must not import other modules');
});

test('i18n: he/ar/en define the same non-empty oa* keys, and every T("oa…") used exists', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const keys = {};
  for (const lang of ['he', 'ar', 'en']) {
    keys[lang] = new Set();
    for (const m of html.matchAll(new RegExp(`Object\\.assign\\(L\\.${lang},\\{(oa[\\s\\S]*?)\\}\\);`, 'g')))
      for (const k of m[1].matchAll(/(oa\w*):"([^"]*)"/g)) { assert.ok(k[2].trim(), `${lang}.${k[1]} empty`); keys[lang].add(k[1]); }
    assert.ok(keys[lang].size > 10, `${lang} oa keys found`);
  }
  assert.deepEqual([...keys.ar].sort(), [...keys.he].sort());
  assert.deepEqual([...keys.en].sort(), [...keys.he].sort());
  for (const m of html.matchAll(/T\('(oa\w+)'\)/g)) assert.ok(keys.he.has(m[1]), `missing key ${m[1]}`);
});

test('privacy (UI): pasted text is not saved in drafts or logged, and the box is outside the form', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const draft = html.match(/draftFields\s*=\s*\[([^\]]*)\]/);
  assert.ok(draft && !/oaText/.test(draft[1]), 'oaText must not be a draft field');
  const oaCode = html.split('\n').filter(l => /\boa[A-Z]\w*\(|oaText|oaRes/.test(l)).join('\n');
  assert.ok(!/console\.|localStorage|sessionStorage|fetch\(|setDoc|addDoc|updateDoc/.test(oaCode), 'assistant code must not log, store or send');
  const box = html.indexOf('id="oaBox"'), form = html.indexOf('id="form"');
  assert.ok(box > 0 && form > box && html.slice(box, form).includes('</details>'), 'assistant box sits before and outside the order form');
});

// ---------- M4 stabilization: regressions found in the manual emulator demo (synthetic messages) ----------
test('Arabic natural phrasing: "من شارع X" ends at the drop-off cue (لشارع / الى شارع)', () => {
  let f = P('من شارع الجليل 12 حيفا لشارع هرتسل 5 تل ابيب، التوصيل 30 شيكل');
  assert.equal(f.from.value, 'شارع الجليل 12 حيفا'); assert.equal(f.to.value, 'شارع هرتسل 5 تل ابيب'); assert.equal(f.price.value, 30);
  f = P('بدي توصيلة من شارع الجليل 12 حيفا الى شارع هرتسل 5 تل ابيب الساعة 6 المسا');
  assert.equal(f.from.value, 'شارع الجليل 12 حيفا'); assert.equal(f.to.value, 'شارع هرتسل 5 تل ابيب'); assert.equal(f.time.value, '18:00');
});
test('Arabic labels: "التسليم:" / "الاستلام:" are labels, never part of an address', () => {
  let f = P('من شارع يافا 20 القدس التسليم: شارع الملك جورج 7');
  assert.equal(f.from.value, 'شارع يافا 20 القدس'); assert.equal(f.to.value, 'شارع الملك جورج 7');
  f = P('الاستلام: شارع يافا 20 القدس\nالتسليم: شارع الملك جورج 7 القدس\nالتوصيل 25 شيكل');
  assert.equal(f.from.value, 'شارع يافا 20 القدس'); assert.equal(f.to.value, 'شارع الملك جورج 7 القدس'); assert.equal(f.price.value, 25);
  for (const k of ['from', 'to']) assert.ok(!/تسليم|استلام/.test(f[k].value || ''), k);
  f = P('التوصيل 30 شيكل، الدفع عند التسليم 80 شيكل، من شارع يافا 20 الى شارع هرتسل 3');
  assert.equal(f.cash.value, 80); assert.equal(f.price.value, 30); assert.equal(f.to.value, 'شارع هرتسل 3');
});
test('direction cues in Hebrew and English end the pickup address', () => {
  let f = P('איסוף מרחוב הרצל 10 חיפה לרחוב יפו 5 ירושלים');
  assert.equal(f.from.value, 'רחוב הרצל 10 חיפה'); assert.equal(f.to.value, 'רחוב יפו 5 ירושלים');
  f = P('from Herzl St 10 to Jaffa St 5');
  assert.equal(f.from.value, 'Herzl St 10'); assert.equal(f.to.value, 'Jaffa St 5');
  f = P('pickup from 12 Main Street to 5 Oak Road');
  assert.equal(f.from.value, '12 Main Street'); assert.equal(f.to.value, '5 Oak Road');
});
test('mixed-language messages: cues in one language, addresses in another', () => {
  let f = P('من Herzl St 10 الى Jaffa St 5، التوصيل 25 شيكل');
  assert.equal(f.from.value, 'Herzl St 10'); assert.equal(f.to.value, 'Jaffa St 5'); assert.equal(f.price.value, 25);
  f = P('من רחוב הרצל 10 חיפה الى רחוב יפו 5 ירושלים، التوصيل 30 شيكل');
  assert.equal(f.from.value, 'רחוב הרצל 10 חיפה'); assert.equal(f.to.value, 'רחוב יפו 5 ירושלים'); assert.equal(f.price.value, 30);
  f = P('איסוף: شارع الجليل 12 حيفا\nמסירה: רחוב יפו 5 ירושלים');
  assert.equal(f.from.value, 'شارع الجليل 12 حيفا'); assert.equal(f.to.value, 'רחוב יפו 5 ירושלים');
  f = P('pickup: Herzl St 10 Haifa\nالتسليم: شارع يافا 20 القدس\n0521234567');
  assert.equal(f.from.value, 'Herzl St 10 Haifa'); assert.equal(f.to.value, 'شارع يافا 20 القدس'); assert.equal(f.phone.value, '0521234567');
  f = P('הי, from Herzl St 10 to רחוב יפו 5 ירושלים, 30 ₪ משלוח');
  assert.equal(f.from.value, 'Herzl St 10'); assert.equal(f.to.value, 'רחוב יפו 5 ירושלים'); assert.equal(f.price.value, 30);
  // a price without an explicit delivery-fee role stays unfilled in every language (never guessed)
  for (const s of ['מחיר 40 ש"ח', 'price 35 ILS', 'السعر 40 شيكل']) assert.equal(P(s).price.value ?? null, null, s);
});
test('a street word alone is never an address', () => {
  const f = P('من حي الكرمل شارع 4 الى دوار الساعة');
  assert.equal(f.from.value, 'حي الكرمل شارع 4');
  assert.notEqual(f.to.value, 'دوار');
});
