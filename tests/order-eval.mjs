// Evaluates public/order-parse.js on the synthetic message sets.
//   node --no-warnings tests/order-eval.mjs dev [--errors]     development set (used for tuning)
//   node --no-warnings tests/order-eval.mjs test [--errors]    held-out set (run once, never tuned on)
// "Filled" = a value the UI would fill automatically (level 'high'). Low-level suggestions are counted
// separately: they are never filled without a click. A critical error is a filled phone, price, cash,
// pickup or drop-off value that differs from the gold value (including gold = none).
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseOrderMessage, FIELDS } from '../public/order-parse.js';

const set = process.argv[2] || 'dev', showErrors = process.argv.includes('--errors'), asJson = process.argv.includes('--json');
const file = new URL(`./fixtures/order-messages-${set}.json`, import.meta.url);
const raw = readFileSync(file); const { messages } = JSON.parse(raw);
const NOW = new Date(2026, 11, 14, 15, 0, 0); // Monday 14 Dec 2026, 15:00 local (the fixtures' reference)
const CRITICAL = new Set(['phone', 'price', 'cash', 'from', 'to']);
const norm = (f, v) => v == null ? null : (f === 'from' || f === 'to')
  ? String(v).normalize('NFC').replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660)).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[,،.'"״׳\-:()]/g, ' ').replace(/\s+/g, ' ').trim()
  : String(v);

const langs = ['he', 'ar', 'en', 'mixed'];
const blank = () => ({ gold: 0, filled: 0, tp: 0, fp: 0, critical: 0, lowOffered: 0, lowCorrect: 0, abstainOk: 0, goldNull: 0 });
const stats = {}; for (const l of [...langs, 'all']) { stats[l] = {}; for (const f of [...FIELDS, '*']) stats[l][f] = blank(); }
const errors = []; let perfect = 0;
const t0 = performance.now();
for (const m of messages) {
  const r = parseOrderMessage(m.text, { now: NOW }); let ok = true;
  for (const f of FIELDS) {
    const g = norm(f, m.gold[f] ?? null), res = r.fields[f], v = norm(f, res.value), filled = res.level === 'high';
    for (const l of [m.lang, 'all']) for (const k of [f, '*']) {
      const s = stats[l][k];
      if (g != null) s.gold++; else s.goldNull++;
      if (filled) { s.filled++; if (v === g) s.tp++; else { s.fp++; if (CRITICAL.has(f)) s.critical++; } }
      else if (g == null) s.abstainOk++;
      if (res.level === 'low') { s.lowOffered++; if (v === g) s.lowCorrect++; }
    }
    const wrong = filled ? v !== g : g != null;
    if (wrong) { ok = false; errors.push({ id: m.id, field: f, gold: m.gold[f] ?? null, got: res.value, level: res.level, reason: res.reason, candidates: res.candidates, critical: filled && CRITICAL.has(f) }); }
  }
  if (ok) perfect++;
}
const ms = performance.now() - t0;
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '—';
if (asJson) { console.log(JSON.stringify({ set, sha256: createHash('sha256').update(raw).digest('hex'), messages: messages.length, perfect, stats, errors }, null, 1)); process.exit(0); }
console.log(`set=${set}  messages=${messages.length}  sha256=${createHash('sha256').update(raw).digest('hex').slice(0, 16)}…  parse time ${(ms / messages.length).toFixed(2)} ms/message`);
console.log(`messages with every field right (filled correctly or correctly left empty): ${perfect}/${messages.length}`);
for (const l of [...langs, 'all']) {
  const c = messages.filter(m => l === 'all' || m.lang === l).length;
  console.log(`\n[${l}] ${c} messages`);
  console.log('field    gold filled  TP  FP  precision  recall  critical  low-offered(correct)');
  for (const f of [...FIELDS, '*']) {
    const s = stats[l][f];
    console.log(`${(f === '*' ? 'ALL' : f).padEnd(8)} ${String(s.gold).padStart(4)} ${String(s.filled).padStart(6)} ${String(s.tp).padStart(3)} ${String(s.fp).padStart(3)}  ${pct(s.tp, s.filled).padStart(9)} ${pct(s.tp, s.gold).padStart(7)} ${String(s.critical).padStart(9)}  ${s.lowOffered}(${s.lowCorrect})`);
  }
}
if (showErrors) { console.log('\nmismatches:'); for (const e of errors) console.log(`${e.critical ? '!!' : '  '} ${e.id} ${e.field}: gold=${JSON.stringify(e.gold)} got=${JSON.stringify(e.got)} (${e.level}${e.reason ? ', ' + e.reason : ''}${e.candidates?.length ? ', candidates ' + JSON.stringify(e.candidates) : ''})`); }
