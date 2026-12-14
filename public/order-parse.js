// Order Assistant, Phase 1: a free, rule-based parser that runs only in the browser.
// It reads a pasted customer message (Hebrew, Arabic incl. colloquial, English, or mixed) and
// proposes values for the existing order form. It never sends anything anywhere, never stores the
// message, and never guesses: when a value is ambiguous it returns no value (level 'none') and,
// where useful, the candidates for the user to choose from.
//
// Each field: { value, level: 'high'|'low'|'none', score, reason, candidates }
//   high: explicit and unambiguous; the UI may fill an EMPTY field with it (the user still reviews)
//   low:  plausible but needs the user's confirmation (never filled automatically)
//   none: nothing found, or ambiguous (see candidates)
// `score` is a heuristic indicator for display/sorting only. It is NOT a calibrated probability.

export const FIELDS = ['from', 'to', 'day', 'time', 'price', 'phone', 'cash'];
export const LIMITS = { price: [1, 2000], cash: [0, 5000], text: 2000, address: 80 };

const MASK = '\uE000';
const LN = '\\p{L}\\p{N}';
const B = `(?<![${LN}])`, E = `(?![${LN}])`;
// Attached Hebrew/Arabic prefixes allowed before keywords (and, in, to, from, the, ...).
const PFX = '(?:[ובלמהשכ]{1,2}|و|ف|ب|ل|ال|وال|بال|لل|فال)?';

const FOLD = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ة': 'ه', 'ؤ': 'و', 'ئ': 'ي' };
// Same-length folding (one code point in, one code point out) so offsets match the base text.
function fold(s) { let o = ''; for (const ch of s) o += FOLD[ch] || (ch >= 'A' && ch <= 'Z' ? ch.toLowerCase() : ch); return o; }

export function normalize(text) {
  return String(text == null ? '' : text).slice(0, LIMITS.text)
    .replace(/[\u0660-\u0669]/g, c => String(c.charCodeAt(0) - 0x660))
    .replace(/[\u06F0-\u06F9]/g, c => String(c.charCodeAt(0) - 0x6F0))
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u0640]/g, '')
    .replace(/[\u064B-\u0652\u0670]/g, '')
    .replace(/[״“”„]/g, '"').replace(/[׳‘’`´]/g, "'")
    .replace(/[\u2010-\u2015\u2212\u05BE]/g, '-')
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/\uE000/g, ' ');
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alts = list => [...new Set(list.map(fold))].sort((a, b) => b.length - a.length).map(w => esc(w).replace(/ /g, '\\s+')).join('|');
const kw = (list, prefix = true) => new RegExp(`${B}${prefix ? PFX : ''}(?:${alts(list)})${E}`, 'gu');

// ---------- vocabularies (written naturally; folded at load) ----------
const W = {
  today: ['היום', 'הערב', 'הלילה', 'اليوم', 'الليلة', 'today', 'tonight', 'el yom', 'elyom'],
  tomorrow: ['מחר', 'بكرا', 'بكرة', 'بكره', 'غدا', 'tomorrow', 'bukra', 'bokra', 'bukrah'],
  after: ['מחרתיים', 'بعد بكرا', 'بعد بكرة', 'بعد بكره', 'بعد غد', 'the day after tomorrow', 'ba3d bukra'],
  pm: ['בערב', 'בלילה', 'אחה"צ', 'אחר הצהריים', 'המסא', 'المسا', 'المساء', 'مساء', 'مسا', 'بالليل', 'الليل', 'في الليل', 'العصر', 'عصرا', 'pm', 'p.m', 'p.m.', 'in the evening', 'evening', 'at night', 'afternoon', 'in the afternoon', 'masa', 'el masa', 'bel masa', 'bil masa', 'bl masa', 'el 3asr', '3asr'],
  am: ['בבוקר', 'בוקר', 'الصبح', 'صباحا', 'الصباح', 'صبحا', 'am', 'a.m', 'a.m.', 'in the morning', 'morning', 'el sob7', 'el sobo7', 'sob7'],
  noon: ['בצהריים', 'בצהרים', 'צהריים', 'الضهر', 'الظهر', 'ظهرا', 'ضهرا', 'noon', 'midday'],
  marker: ['בשעה', 'שעה', 'ב-', 'الساعة', 'الساعه', 'ساعة', 'الساعة ال', 'at', '@', 'sa3a', 'el sa3a', '3al sa3a', 'al sa3a'],
  half: ['וחצי', 'חצי', 'ونص', 'ونصف', 'and a half', 'w nos', 'wnos'],
  quarter: ['ורבע', 'وربع', 'and a quarter', 'w rob3'],
  quarterTo: ['פחות רבע', 'الا ربع', 'إلا ربع', 'غير ربع'],
  now: ['עכשיו', 'מיד', 'כעת', 'הלא', 'هلا', 'هلأ', 'هلق', 'هسا', 'هسع', 'الآن', 'الان', 'حالا', 'asap', 'a.s.a.p', 'right now', 'now'],
  cash: ['לגבות', 'גבייה', 'גביה', 'מזומן', 'במזומן', 'מזומנים', 'حصل', 'حصلي', 'حصلها', 'حصله', 'تحصيل', 'كاش', 'نقدا', 'نقدي', 'نقدًا', 'عند الاستلام', 'الدفع عند الاستلام', 'عند التسليم', 'collect', 'cod', 'c.o.d', 'cash', 'cash on delivery', 'in cash'],
  price: ['משלוח', 'דמי משלוח', 'מחיר משלוח', 'המשלוח', 'לשליח', 'השליח יקבל', 'תשלום לשליח', 'توصيل', 'التوصيل', 'توصيلة', 'التوصيلة', 'أجرة', 'اجرة', 'أجرة التوصيل', 'سعر التوصيل', 'سعر التوصيلة', 'للمرسل', 'المرسل', 'للسائق', 'السائق', 'fee', 'delivery fee', 'your fee', 'courier', 'the courier', 'driver', 'the driver', 'delivery cost', 'delivery price'],
  paid: ['שולם', 'כבר שולם', 'שולם באשראי', 'לא לגבות', 'לא לגבות כלום', 'ללא גבייה', 'לא צריך לשלם', 'לא צריך לשלם כלום', 'مدفوع', 'مدفوعة', 'مدفوع مسبقا', 'مدفوعه', 'already paid', 'paid', 'prepaid', 'pre-paid', 'no cash', 'nothing to collect'],
  currency: ['₪', 'ש"ח', 'שח', 'שקל', 'שקלים', 'שקל חדש', 'شيكل', 'شيقل', 'شواقل', 'ليرة', 'ليرات', 'nis', 'ils', 'shekel', 'shekels', 'shekalim'],
  phoneWord: ['טלפון', 'טל', "טל'", 'נייד', 'פלאפון', 'רقم', 'رقم', 'تلفون', 'تلفوني', 'جوال', 'موبايل', 'phone', 'tel:', 'tel.', 'mobile', 'call', 'number'],
  toStrong: ['כתובת למסירה', 'כתובת מסירה', 'כתובת', 'מסירה', 'למסור', 'יעד', 'לכתובת', 'משלוח', 'המשלוח', 'לשלוח', 'العنوان', 'عنوان', 'لعند', 'توصيل على', 'التوصيل على', 'التوصيلة على', 'توصيلة على', 'وصل على', 'وصلها على', 'تسليم', 'تسليم على', 'تسليم الى', 'تسليم إلى', 'عنوان التسليم', 'مكان التسليم', 'توصيل الى', 'توصيل إلى', 'address', 'destination', 'deliver to', 'delivery to', 'drop off at', 'drop-off at', 'drop off', 'drop-off', 'deliver at', 'el 3enwan'],
  toWeak: ['على', 'الى', 'إلى', 'to'],
  fromStrong: ['איסוף', 'לאסוף', 'استلام من', 'استلام', 'عنوان الاستلام', 'مكان الاستلام', 'pickup from', 'pick up from', 'pickup at', 'pick up at', 'pick-up at', 'pickup', 'pick up', 'collect from'],
  fromWeak: ['من', 'خذ من', 'from'],
  street: ['רחוב', "רח'", 'שדרות', "שד'", 'דרך', 'סמטת', 'כיכר', 'שכונת', 'شارع', 'حي', 'حارة', 'دوار', 'طريق', 'ساحة', 'st', 'st.', 'street', 'rd', 'rd.', 'road', 'blvd', 'boulevard', 'ave', 'avenue', 'lane', 'way', 'square', 'sq'],
  detail: ['קומה', 'דירה', 'כניסה', 'בניין', 'طابق', 'الطابق', 'شقة', 'مدخل', 'floor', 'apt', 'apartment', 'entrance', 'flat', 'suite'],
  orderId: ['מספר', "מס'", 'number', 'no.', 'no', 'رقم', '#'],
};
const HOURS = {
  'אחת': 1, 'שתיים': 2, 'שתים': 2, 'שלוש': 3, 'ארבע': 4, 'חמש': 5, 'שש': 6, 'שבע': 7, 'שמונה': 8, 'תשע': 9, 'עשר': 10, 'אחת עשרה': 11, 'שתים עשרה': 12,
  'وحدة': 1, 'واحدة': 1, 'وحده': 1, 'تنتين': 2, 'ثنتين': 2, 'اثنتين': 2, 'تلاتة': 3, 'ثلاثة': 3, 'تلاته': 3, 'اربعة': 4, 'أربعة': 4, 'خمسة': 5, 'خمسه': 5, 'ستة': 6, 'سته': 6, 'سبعة': 7, 'سبعه': 7, 'تمانية': 8, 'ثمانية': 8, 'تمنية': 8, 'تسعة': 9, 'تسعه': 9, 'عشرة': 10, 'عشره': 10, 'حداشر': 11, 'احدعش': 11, 'اطناشر': 12, 'طنعش': 12,
  'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10, 'eleven': 11, 'twelve': 12,
};
const HOUR_MAP = Object.fromEntries(Object.entries(HOURS).map(([k, v]) => [fold(k), v]));
const DOW = [
  [0, ['ראשון', 'الأحد', 'الاحد', 'sunday']], [1, ['שני', 'الاثنين', 'الإثنين', 'الاتنين', 'التنين', 'monday']],
  [2, ['שלישי', 'الثلاثاء', 'الثلاثا', 'التلاتا', 'التلات', 'tuesday']], [3, ['רביעי', 'الأربعاء', 'الاربعاء', 'الاربعا', 'الأربعا', 'wednesday']],
  [4, ['חמישי', 'الخميس', 'thursday']], [5, ['שישי', 'الجمعة', 'الجمعه', 'friday']], [6, ['שבת', 'السبت', 'saturday']],
];

const R = {
  today: kw(W.today), tomorrow: kw(W.tomorrow), after: kw(W.after), now: kw(W.now),
  cash: kw(W.cash), price: kw(W.price), paid: kw(W.paid), phoneWord: kw(W.phoneWord),
  toStrong: kw(W.toStrong), toWeak: kw(W.toWeak, false), fromStrong: kw(W.fromStrong), fromWeak: kw(W.fromWeak, false),
  detail: kw(W.detail),
};
const PERIOD_ALT = `${alts(W.pm)}|${alts(W.am)}|${alts(W.noon)}`;
const HOUR_ALT = `\\d{1,2}|${alts(Object.keys(HOURS))}`;
const FRAC_ALT = `${alts(W.half)}|${alts(W.quarter)}|${alts(W.quarterTo)}`;
const MARK_ALT = alts(W.marker);
const CURRENCY_RE = new RegExp(`(?:₪|${alts(W.currency.filter(c => c !== '₪'))})`, 'u');
const STREET_RE = new RegExp(`${B}(?:${alts(W.street)})${E}`, 'u');
// A direction cue that starts the OTHER address ends the current one: "من شارع X الى شارع Y", "from X to 5 Y St",
// "מרחוב X לרחוב Y", "لشارع Y". Requires a street word (or, for English to/from, a house number) right after the cue.
const EN_STREETS = W.street.filter(w => /^[a-z.]+$/.test(w)), AR_STREETS = W.street.filter(w => /[\u0600-\u06FF]/.test(w)), HE_STREETS = W.street.filter(w => /[\u0590-\u05FF]/.test(w));
const DIR_RE = new RegExp(`${B}(?:(?:${alts([...W.toWeak, ...W.fromWeak, 'خذ من'])})\\s+(?=(?:${alts(W.street)})${E})|(?:${alts([...W.toWeak, ...W.fromWeak])})\\s+(?=\\d|(?:[a-z'.-]+\\s+){1,2}(?:${alts(EN_STREETS)})${E})|ل(?=(?:${alts(AR_STREETS)})${E})|[ו]?[למ](?=-|(?:${alts(HE_STREETS)})${E}))`, 'gu');
const STREET_ONLY_RE = new RegExp(`^(?:(?:${alts(W.street)})\\s*)+$`, 'u');
// Any cue that ends an address: other fields' keywords, days, periods, markers.
const STOP_RE = new RegExp(`${B}${PFX}(?:${[W.today, W.tomorrow, W.after, W.pm, W.am, W.noon, W.now, W.cash, W.price.filter(p => !['משלוח', 'המשלוח'].includes(p)), W.paid, W.phoneWord, W.toStrong, W.fromStrong, W.marker.filter(m => !['ב-', '@'].includes(m)), ['please', 'בבקשה', 'لو سمحت', 'شكرا', 'תודה', 'thanks', 'thank you', 'call', 'phone']].map(alts).join('|')})${E}`, 'gu');

function langOf(s) {
  const he = (s.match(/[\u0590-\u05FF]/g) || []).length, ar = (s.match(/[\u0600-\u06FF]/g) || []).length, la = (s.match(/[A-Za-z]/g) || []).length;
  const n = [he, ar, la].filter(x => x > 0).length;
  return n > 1 ? 'mixed' : he ? 'he' : ar ? 'ar' : la ? 'en' : 'unknown';
}

// ---------- the working text: base (for output) + folded (for matching), same length ----------
class Text {
  constructor(base) { this.s = base; this.f = fold(base); if (this.f.length !== this.s.length) this.f = this.s.toLowerCase(); }
  mask(a, b) { const m = MASK.repeat(Math.max(0, b - a)); this.s = this.s.slice(0, a) + m + this.s.slice(b); this.f = this.f.slice(0, a) + m + this.f.slice(b); }
  *all(re) { re.lastIndex = 0; let m; while ((m = re.exec(this.f))) { yield m; if (m[0] === '') re.lastIndex++; } }
}

const none = (reason = '', candidates = []) => ({ value: null, level: 'none', score: 0, reason, candidates });
const pick = (value, level, score, reason) => ({ value, level, score, reason, candidates: [] });
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return x; };

// ---------- phones ----------
function phones(t) {
  const found = new Map(); let invalid = false;
  const runRe = /(?:\+|00)?\d[\d \-.()]*\d/g;
  for (const m of t.all(runRe)) {
    const toks = []; const tokRe = /\S+/g; let x;
    while ((x = tokRe.exec(m[0]))) toks.push({ s: x[0], a: m.index + x.index, b: m.index + x.index + x[0].length });
    for (let i = 0; i < toks.length; i++) {
      let hit = null;
      for (let j = Math.min(toks.length - 1, i + 5); j >= i; j--) {
        const raw = toks.slice(i, j + 1).map(k => k.s).join('');
        let d = raw.replace(/\D/g, '');
        if (/^00972/.test(d)) d = '0' + d.slice(5); else if (/^972/.test(d)) d = '0' + d.slice(3);
        d = d.replace(/^00(?=5)/, '0');
        if (/^(?:05\d{8}|07\d{8}|0[23489]\d{7})$/.test(d)) { hit = { d, a: toks[i].a, b: toks[j].b, j }; break; }
      }
      if (hit) { found.set(hit.d, (found.get(hit.d) || []).concat([[hit.a, hit.b]])); i = hit.j; continue; }
    }
    const digits = m[0].replace(/\D/g, '');
    if (digits.length >= 7) { if (![...found.values()].flat().some(([a, b]) => a >= m.index && b <= m.index + m[0].length)) invalid = invalid || /^(?:\+?972|05|0[2-9])/.test(m[0].replace(/[^\d+]/g, '')); t.mask(m.index, m.index + m[0].length); }
  }
  for (const spans of found.values()) for (const [a, b] of spans) t.mask(a, b);
  const list = [...found.keys()];
  if (list.length === 1) return pick(list[0], 'high', 0.95, 'phone-format');
  if (list.length > 1) return none('several-phones', list);
  return none(invalid ? 'invalid-phone' : '');
}

function orderIds(t) {
  const re = new RegExp(`(?:#\\s*\\d{1,8}|${B}(?:${alts(['מספר', "מס'", 'number', 'no.', 'رقم', 'order no', 'order'])})\\s*#?\\s*\\d{1,8}(?![\\d:/]))`, 'gu');
  for (const m of t.all(re)) t.mask(m.index, m.index + m[0].length);
}

// ---------- dates and days ----------
function days(t, now, lang) {
  const out = []; const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dateRe = /(?<![\d/.:])(\d{1,2})(\/|\.)(\d{1,2})(?:\2(\d{2}|\d{4}))?(?![\d/.]|:\d)/g;
  for (const m of t.all(dateRe)) {
    const d = +m[1], mo = +m[3]; let y = m[4] ? +m[4] : today.getFullYear(); if (y < 100) y += 2000;
    if (m[2] === '.' && !m[4]) { const before = t.f.slice(Math.max(0, m.index - 12), m.index); if (!/(?:ב-?|בתאריך|تاريخ|بتاريخ|date|on)\s*$/u.test(before)) continue; }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    let dt = new Date(y, mo - 1, d); if (dt.getMonth() !== mo - 1) continue;
    if (!m[4] && dt < today) dt = new Date(y + 1, mo - 1, d);
    const unclear = lang === 'en' && d <= 12 && mo <= 12 && d !== mo;
    out.push({ v: iso(dt), level: unclear ? 'low' : 'high', reason: unclear ? 'date-order-unclear' : 'date' });
    t.mask(m.index, m.index + m[0].length);
  }
  for (const m of t.all(R.after)) { out.push({ v: iso(addDays(today, 2)), level: 'high', reason: 'day-after-tomorrow' }); t.mask(m.index, m.index + m[0].length); }
  for (const m of t.all(R.tomorrow)) { out.push({ v: iso(addDays(today, 1)), level: 'high', reason: 'tomorrow' }); t.mask(m.index, m.index + m[0].length); }
  for (const m of t.all(R.today)) { out.push({ v: iso(today), level: 'high', reason: 'today', pm: /ערב|לילה|ليل|tonight/.test(m[0]) }); t.mask(m.index, m.index + m[0].length); }
  for (const [dow, names] of DOW) {
    const he = names.filter(n => /[\u0590-\u05FF]/.test(n)), rest = names.filter(n => !/[\u0590-\u05FF]/.test(n));
    const parts = [];
    if (he.length) parts.push(`${B}[ו]?(?:ב)?יום\\s+(?:${alts(he)})${E}` + (dow === 6 ? `|${B}[ו]?(?:ב)?(?:${alts(he)})${E}` : ''));
    if (rest.length) parts.push(`${B}(?:(?:يوم|on|this)\\s+)?(?:${alts(rest)})${E}`);
    const re = new RegExp(parts.join('|'), 'gu');
    for (const m of t.all(re)) {
      let diff = (dow - today.getDay() + 7) % 7;
      if (diff === 0) out.push({ v: null, level: 'none', reason: 'weekday-is-today' });
      else out.push({ v: iso(addDays(today, diff)), level: 'high', reason: 'weekday' });
      t.mask(m.index, m.index + m[0].length);
    }
  }
  return out;
}

// ---------- times ----------
function to24(h, period) {
  if (period === 'pm') return h === 12 ? 12 : h + 12;
  if (period === 'am') return h === 12 ? 0 : h;
  if (period === 'noon') return h === 12 || h === 11 ? h : (h >= 1 && h <= 6 ? h + 12 : null);
  return null;
}
function periodOf(word) {
  const w = fold(word || '').trim(); if (!w) return null;
  const has = list => list.some(x => fold(x) === w);
  return has(W.pm) ? 'pm' : has(W.am) ? 'am' : has(W.noon) ? 'noon' : null;
}
const hourVal = s => { if (/^\d+$/.test(s)) return +s; return HOUR_MAP[fold(s).replace(/\s+/g, ' ')] ?? null; };
function fracOf(word) {
  const w = fold(word || '').replace(/\s+/g, ' ').trim(); if (!w) return 0;
  if (W.half.map(fold).includes(w)) return 30; if (W.quarter.map(fold).includes(w)) return 15; if (W.quarterTo.map(fold).includes(w)) return -15; return 0;
}
function times(t, now) {
  const out = [];
  const push = (h, mi, a, b, reason, level = 'high') => { out.push({ v: h == null ? null : `${pad(h)}:${pad(mi)}`, level: h == null ? 'none' : level, reason }); t.mask(a, b); };
  const nearPeriod = (a, b) => { // a period word right before or right after the expression (same clause)
    const after = t.f.slice(b, b + 24).match(new RegExp(`^\\s*(?:-\\s*)?(${PERIOD_ALT})${E}`, 'u'));
    if (after) return { p: periodOf(after[1]), end: b + after[0].length };
    const before = t.f.slice(Math.max(0, a - 26), a).match(new RegExp(`${B}(${PERIOD_ALT})\\s*(?:(?:${MARK_ALT})\\s*-?\\s*)?$`, 'u'));
    if (before) return { p: periodOf(before[1]), end: b };
    return null;
  };
  // 1) H:MM (24-hour as written, unless a period word says otherwise)
  for (const m of t.all(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])(\s*(?:a\.?m\.?|p\.?m\.?)(?![\p{L}]))?/gu)) {
    let h = +m[1]; const mi = +m[2]; let end = m.index + m[0].length;
    const p = m[3] ? (/p/i.test(m[3]) ? 'pm' : 'am') : (h >= 1 && h <= 12 ? nearPeriod(m.index, end)?.p : null);
    if (p && h >= 1 && h <= 12) { const c = to24(h, p); if (c == null) { push(null, 0, m.index, end, 'period-unclear'); continue; } h = c; }
    push(h, mi, m.index, end, 'clock');
  }
  // 2) "quarter to X" (Hebrew)
  for (const m of t.all(new RegExp(`${B}רבע\\s+ל-?(${HOUR_ALT})${E}`, 'gu'))) {
    const h0 = hourVal(m[1]); const np = nearPeriod(m.index, m.index + m[0].length);
    if (!h0 || h0 > 12 || !np?.p) { push(null, 0, m.index, m.index + m[0].length, 'hour-without-period'); continue; }
    const h = to24(h0, np.p); push(h == null ? null : (h + 23) % 24, h == null ? 0 : 45, m.index, Math.max(np.end, m.index + m[0].length), 'quarter-to');
  }
  // 3) [marker] hour [fraction] [period]  /  period [marker] hour [fraction]
  const core = `(?:(${MARK_ALT})\\s*-?\\s*)?(${HOUR_ALT})(?:\\s*(${FRAC_ALT}))?`;
  for (const m of t.all(new RegExp(`${B}${core}(?:\\s*(?:-\\s*)?(${PERIOD_ALT}))?${E}`, 'gu'))) {
    const [all, marker, hs, frac, per] = m; const h0 = hourVal(hs); if (h0 == null) continue;
    const a = m.index, b = a + all.length; let p = per ? periodOf(per) : null;
    if (!p) { const np = nearPeriod(a, b); if (np) p = np.p; }
    if (!marker && !p) continue;                       // a bare number is never a time
    if (/^\d+$/.test(hs) && (h0 > 23 || hs.length > 2)) continue;
    if (marker && !p && !frac) {                       // marker + bare hour: a time only if nothing word-like follows
      const next = t.f.slice(b).match(/^\s*([\p{L}]+)/u);
      if (next && !new RegExp(`^(?:${alts([...W.today, ...W.tomorrow, ...W.after])})$`, 'u').test(next[1])) continue;
      if (/^\d+$/.test(hs) && h0 >= 13 && h0 <= 23) { push(h0, 0, a, b, 'hour-24'); continue; }
      push(null, 0, a, b, 'hour-without-period'); continue;
    }
    if (!p) { push(null, 0, a, b, 'hour-without-period'); continue; }
    if (h0 < 1 || h0 > 12) { if (h0 >= 13 && h0 <= 23) push(h0, 0, a, b, 'hour-24'); continue; }
    const fr = fracOf(frac); let h = to24(h0, p); if (h == null) { push(null, 0, a, b, 'period-unclear'); continue; }
    let mi = 0; if (fr === 30 || fr === 15) mi = fr; else if (fr === -15) { h = (h + 23) % 24; mi = 45; }
    push(h, mi, a, b, 'hour-with-period');
  }
  // 4) "at noon"
  for (const m of t.all(new RegExp(`${B}(?:at\\s+)?(?:noon|midday)${E}`, 'gu'))) push(12, 0, m.index, m.index + m[0].length, 'noon');
  // 5) relative: in N minutes/hours, now
  const rel = [
    [`(?:בעוד|in|بعد)\\s+(?:${alts(['חצי שעה', 'half an hour', 'نص ساعة', 'نصف ساعة', 'نص ساعه', 'نصف ساعه'])})`, 30],
    [`(?:בעוד|in|بعد)\\s+(?:${alts(['שעה וחצי', 'an hour and a half', 'ساعة ونص', 'ساعه ونص'])})`, 90],
    [`(?:בעוד|in|بعد)\\s+(?:${alts(['שעתיים', 'two hours', 'ساعتين'])})`, 120],
    [`(?:בעוד|in|بعد)\\s+(?:${alts(['שעה', 'an hour', 'one hour', 'ساعة', 'ساعه'])})`, 60],
  ];
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const relPush = (mins, a, b) => { const tm = nowMin + mins; if (tm >= 24 * 60) { push(null, 0, a, b, 'relative-past-midnight'); return; } const r5 = Math.ceil(tm / 5) * 5; push(Math.floor(r5 / 60) % 24, r5 % 60, a, b, 'relative'); out[out.length - 1].relative = true; };
  for (const [src, mins] of rel) for (const m of t.all(new RegExp(`${B}${src}${E}`, 'gu'))) relPush(mins, m.index, m.index + m[0].length);
  for (const m of t.all(new RegExp(`${B}(?:בעוד|in|بعد)\\s+(\\d{1,3})\\s*(${alts(['דקות', "דק'", 'minutes', 'mins', 'min', 'دقيقة', 'دقيقه', 'دقايق', 'دقائق', 'שעות', 'hours', 'hrs', 'ساعات'])})${E}`, 'gu'))) {
    const n = +m[1], hrs = /שעות|hour|hrs|ساعات/u.test(m[2]); if (n <= 0 || (hrs ? n > 12 : n > 600)) continue; relPush(hrs ? n * 60 : n, m.index, m.index + m[0].length);
  }
  for (const m of t.all(R.now)) { relPush(0, m.index, m.index + m[0].length); }
  return out;
}

// ---------- addresses ----------
function capture(t, start) {
  let end = t.s.length;
  const hard = t.s.slice(start).search(/[\n;!?·|\uE000⏰💵📞]|\.(?:\s|$)|\s\/\s|\s-\s|\s–\s/u); if (hard >= 0) end = start + hard;
  STOP_RE.lastIndex = 0; const seg = t.f.slice(start, end); let sm; let cut = seg.length;
  while ((sm = STOP_RE.exec(seg))) { if (sm.index > 0 || sm[0].length) { cut = Math.min(cut, sm.index); break; } }
  DIR_RE.lastIndex = 0; while ((sm = DIR_RE.exec(seg))) { if (sm.index > 0) { cut = Math.min(cut, sm.index); break; } }
  const raw = t.s.slice(start, start + cut);
  const parts = raw.split(/([,،])/u); const keep = []; let words = 0;
  for (let i = 0; i < parts.length; i += 2) {
    const p = parts[i].trim(); if (!p) { if (keep.length) break; else continue; }
    R.detail.lastIndex = 0; if (R.detail.test(fold(p))) break;
    if (keep.length && (/\d{5,}/.test(p) || CURRENCY_RE.test(fold(p)))) break; // a later segment holding money or a long number ends the address
    const wc = p.split(/\s+/).length; if (keep.length && (wc > 4 || keep.length >= 3)) break;
    keep.push(p); words += wc; if (words > 9) break;
  }
  let text = keep.join(', ').replace(/^[\s:\-–]+/, '').replace(/(?:\s+(?:at|on|in|the|and|ב|על|في|و|ו|عند))+\s*$/iu, '').replace(/[\s,،:\-–]+$/u, '').trim();
  return text;
}
function stripPrefix(text, lang) { // attached ל/מ/ב (Hebrew) or ل (Arabic) before the address
  const st = text.match(new RegExp(`^([למב])-\\s*(.+)$`, 'u')); if (st) return { text: st[2], safe: true };
  const s2 = text.match(new RegExp(`^([למב])((?:${alts(W.street.filter(w => /[\u0590-\u05FF]/.test(w)))})${E}.*)$`, 'u')); if (s2) return { text: s2[2], safe: true };
  const a1 = text.match(/^لل(.+)$/u); if (a1) return { text: 'ال' + a1[1], safe: false };
  const a2 = text.match(new RegExp(`^ل((?:${alts(W.street.filter(w => /[\u0600-\u06FF]/.test(w)))})${E}.*)$`, 'u')); if (a2) return { text: a2[1], safe: true };
  const h = text.match(/^([למ])([\u05D0-\u05EA].+)$/u); if (h) return { text: h[2], safe: false };
  const a3 = text.match(/^ل([\u0621-\u064A].+)$/u); if (a3 && !/^لعند/.test(text)) return { text: a3[1], safe: false };
  return { text, safe: true };
}
function addrCandidates(t, kind) {
  const strong = kind === 'to' ? R.toStrong : R.fromStrong, weak = kind === 'to' ? R.toWeak : R.fromWeak;
  const out = [];
  const take = (m, isStrong) => {
    const start = m.index + m[0].length; let raw = capture(t, start); if (!raw) return;
    const sp = stripPrefix(raw, null); const text = sp.text.trim();
    if (!/\p{L}/u.test(text) || text.length > LIMITS.address) return;
    if (STREET_ONLY_RE.test(fold(text))) return;          // a street word alone ("دوار", "street") is not an address
    if (/\d{5,}/.test(text) || CURRENCY_RE.test(fold(text))) return; // never an address: long numbers or money
    const hasNum = /(?<![\d])\d{1,4}(?![\d])/.test(text), hasStreet = STREET_RE.test(fold(text)), wc = text.split(/\s+/).length;
    if (!isStrong && !hasStreet) return;                // weak cues (to/from/على/من) need a street word
    if (wc > 10) return;
    const level = (hasNum || hasStreet) && sp.safe ? 'high' : 'low';
    out.push({ v: text, level, reason: (isStrong ? 'keyword' : 'weak-keyword') + (sp.safe ? '' : '+attached-prefix') + (hasNum ? '+number' : hasStreet ? '+street' : ''), a: m.index, b: start + raw.length + (t.s.slice(start).length - t.s.slice(start).trimStart().length) });
  };
  for (const m of t.all(strong)) take(m, true);
  for (const m of t.all(weak)) take(m, false);
  // Hebrew attached "to"/"from" with a street word or a hyphen: לרחוב / ל-..., מרחוב / מ-...
  const att = kind === 'to' ? 'ל' : 'מ';
  for (const m of t.all(new RegExp(`${B}[ו]?(?=${att}(?:-|(?:${alts(W.street.filter(w => /[\u0590-\u05FF]/.test(w)))})${E}))`, 'gu'))) take({ index: m.index, 0: m[0] }, true);
  if (kind === 'to') for (const m of t.all(new RegExp(`${B}(?=ل(?:${alts(W.street.filter(w => /[\u0600-\u06FF]/.test(w)))})${E})`, 'gu'))) take({ index: m.index, 0: '' }, true);
  return out;
}
const addrKey = s => fold(s).replace(/[,،.'"\-:()]/g, ' ').replace(/\s+/g, ' ').trim();
function resolveAddr(list) {
  const uniq = new Map(); for (const c of list) { const k = addrKey(c.v); const prev = uniq.get(k); if (!prev || (prev.level !== 'high' && c.level === 'high')) uniq.set(k, c); }
  // Drop candidates that are a strict part of a longer one (same keyword region read twice).
  let vals = [...uniq.values()]; vals = vals.filter(c => !vals.some(o => o !== c && addrKey(o.v).length > addrKey(c.v).length && addrKey(o.v).includes(addrKey(c.v))));
  const high = vals.filter(c => c.level === 'high');
  if (high.length === 1) return { r: pick(high[0].v, 'high', 0.85, high[0].reason), used: high };
  if (high.length > 1) return { r: none('several-addresses', high.map(c => c.v)), used: high };
  if (vals.length === 1) return { r: pick(vals[0].v, 'low', 0.5, vals[0].reason), used: vals };
  if (vals.length > 1) return { r: none('several-addresses', vals.map(c => c.v)), used: vals };
  return { r: none(), used: [] };
}

// ---------- money ----------
function money(t) {
  const clauses = []; const sepRe = /[,،;!?\n·|/\uE000]|\.(?=\s|$)|\s(?:and|ו(?=[\u05D0-\u05EA])|و(?=[\u0621-\u064A]))/gu;
  let last = 0, m; sepRe.lastIndex = 0;
  while ((m = sepRe.exec(t.f))) { clauses.push([last, m.index]); last = m.index + (m[0].startsWith(' ') ? 1 : m[0].length); }
  clauses.push([last, t.f.length]);
  const cash = [], price = [], amb = [];
  for (const [a, b] of clauses) {
    const f = t.f.slice(a, b);
    const nums = [...f.matchAll(/(?<![\p{N}.])(\d{1,5}(?:\.\d{1,2})?)(?![\p{N}]|\.\d)/gu)];
    if (!nums.length) continue;
    const kws = [];
    for (const [k, re] of [['cash', R.cash], ['price', R.price]]) { re.lastIndex = 0; let x; while ((x = re.exec(f))) { if (k === 'cash' && /collect\s+(?:from|at)/u.test(f.slice(x.index, x.index + 14))) continue; kws.push({ k, a: x.index, b: x.index + x[0].length }); } }
    const cur = CURRENCY_RE.test(f);
    for (const n of nums) {
      const na = n.index, nb = na + n[0].length, val = +n[1];
      const dist = kws.map(k => ({ k: k.k, d: k.a >= nb ? k.a - nb : na >= k.b ? na - k.b : 0 })).sort((x, y) => x.d - y.d);
      const decimal = /\./.test(n[1]);
      if (dist.length) {
        const best = dist[0], tie = dist.find(x => x.k !== best.k && x.d === best.d);
        if (tie) { amb.push(val); continue; }
        if (decimal) { amb.push(val); continue; }
        (best.k === 'cash' ? cash : price).push(val);
      } else if (cur) amb.push(val);
    }
  }
  R.paid.lastIndex = 0; const paid = R.paid.test(t.f);
  const res = {};
  const one = (vals, [lo, hi], name) => {
    const u = [...new Set(vals)];
    if (u.length === 1) { const v = u[0]; return v >= lo && v <= hi ? pick(v, 'high', 0.85, name + '-keyword') : none('out-of-range', [v]); }
    if (u.length > 1) return none('several-amounts', u);
    return null;
  };
  res.price = one(price, LIMITS.price, 'price') || none(amb.length ? 'amount-without-role' : '', amb.length ? [...new Set(amb)] : []);
  let c = one(cash, LIMITS.cash, 'cash');
  if (paid) c = !c ? pick(0, 'high', 0.8, 'already-paid') : (c.value === 0 ? c : none('paid-but-amount', [c.value]));
  res.cash = c || none(amb.length ? 'amount-without-role' : '', amb.length ? [...new Set(amb)] : []);
  return res;
}

// ---------- main ----------
export function parseOrderMessage(text, opts = {}) {
  const now = opts.now instanceof Date ? opts.now : new Date();
  const base = normalize(text); const lang = langOf(base); const t = new Text(base);
  const fields = {};
  fields.phone = phones(t);
  orderIds(t);
  const ds = days(t, now, lang);
  const ts = times(t, now);
  const toC = addrCandidates(t, 'to'), fromC = addrCandidates(t, 'from');
  // a span claimed as both pickup and drop-off is ambiguous: keep it on the side with the stronger cue
  const to = resolveAddr(toC), from = resolveAddr(fromC);
  fields.to = to.r; fields.from = from.r;
  if (fields.to.value && fields.from.value && addrKey(fields.to.value) === addrKey(fields.from.value)) { fields.to = none('same-as-pickup', [fields.to.value]); fields.from = none('same-as-dropoff', [fields.from.value]); }
  for (const c of [...to.used, ...from.used]) { const i = t.s.indexOf(c.v.split(/[,،]/)[0]); if (i >= 0) t.mask(i, i + c.v.length > t.s.length ? t.s.length : i + c.v.length); }
  // day
  const dv = ds.filter(d => d.v); const dUniq = [...new Set(dv.map(d => d.v))];
  if (ds.some(d => d.reason === 'weekday-is-today') && !dUniq.length) fields.day = none('weekday-is-today');
  else if (dUniq.length === 1) { const d = dv.find(x => x.v === dUniq[0]); fields.day = pick(dUniq[0], d.level, d.level === 'high' ? 0.9 : 0.5, d.reason); }
  else if (dUniq.length > 1) fields.day = none('several-days', dUniq);
  else fields.day = none();
  // time
  const tv = ts.filter(x => x.v); const tUniq = [...new Set(tv.map(x => x.v))];
  if (tUniq.length === 1) { const x = tv.find(y => y.v === tUniq[0]); fields.time = pick(tUniq[0], 'high', 0.85, x.reason); if (x.relative && !dUniq.length) fields.day = pick(iso(now), 'high', 0.85, 'relative-time-today'); }
  else if (tUniq.length > 1) fields.time = none('several-times', tUniq);
  else fields.time = none(ts.length ? ts[0].reason : '');
  const mo = money(t); fields.price = mo.price; fields.cash = mo.cash;
  return { lang, fields };
}

// ---------- applying to the form: pure decision helper ----------
// current: { fieldName: currentValueString }. Returns per field: fill | same | conflict | suggest | ambiguous | none.
export function planApply(result, current = {}) {
  const plan = {};
  for (const f of FIELDS) {
    const r = result.fields[f]; const cur = String(current[f] ?? '').trim(); const val = r.value == null ? '' : String(r.value);
    if (r.level === 'none') plan[f] = { action: r.candidates.length ? 'ambiguous' : 'none', candidates: r.candidates, reason: r.reason };
    else if (cur && cur === val) plan[f] = { action: 'same', value: val };
    else if (r.level === 'low') plan[f] = { action: 'suggest', value: val, reason: r.reason };
    else if (cur) plan[f] = { action: 'conflict', value: val, current: cur, reason: r.reason };
    else plan[f] = { action: 'fill', value: val, reason: r.reason };
  }
  return plan;
}
