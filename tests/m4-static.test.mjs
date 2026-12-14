// Static guards for the M4 stabilization fixes (found in the manual emulator demo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync('public/index.html', 'utf8');

test('dark mode: text drawn on var(--ink) is dark (stop numbers, assistant buttons, price-hint button)', () => {
  const rule = html.match(/html\.dark \.rt-n\.D,html\.dark \.oa-row button,html\.dark \.hint button\{color:#0B0B0B\}/);
  assert.ok(rule, 'dark-mode contrast rule present');
  assert.ok(html.indexOf(rule[0]) > html.indexOf('.rt-n.D{background:var(--ink);color:#fff}'), 'comes after the light rule');
  assert.ok(html.indexOf(rule[0]) > html.indexOf('.oa-row button{'), 'comes after the assistant button rule');
});
test('Order Assistant: addresses filled from a message must be confirmed before publishing', () => {
  assert.match(html, /function oaSet\(f,v\)\{[^\n]*if\(f==='from'\|\|f==='to'\)oaConfirmBox\(OA_FIELDS\[f\]\);\}/);
  const submit = html.slice(html.indexOf("$('form').addEventListener('submit'"));
  const gate = submit.indexOf('if(oaPend.size)'), send = submit.indexOf('saveAddr(');
  assert.ok(gate > 0 && gate < send, 'publishing is blocked before any address is used or geocoded');
  assert.match(html, /if\(id==='fFrom'\|\|id==='fTo'\)oaUnconfirm\(id\)/, 'a manual edit makes it the user\'s own address');
  assert.match(html, /function oaReset\(\)\{[^\n]*oaUnconfirmAll\(\)/, 'reset clears pending confirmations');
  for (const l of ['he', 'ar', 'en']) assert.match(html, new RegExp(`Object\\.assign\\(L\\.${l},\\{oaConfirmAddr:"[^"]+",oaConfirmFirst:"[^"]+"`));
  assert.equal((html.match(/rtNoPos:"[^"]+",rtBadPos:"[^"]+"/g) || []).length, 3, 'rtBadPos in he/ar/en');
});
test('Order Assistant: existing values are replaced only by an explicit click (conflict row)', () => {
  assert.match(html, /p\.action==='conflict'\)row\([^\n]*oaBtn\(T\('oaReplace'\),\(\)=>\{oaSet\(f,p\.value\)/);
  assert.match(html, /for\(const f of Object\.keys\(OA_FIELDS\)\)if\(pl\[f\]\.action==='fill'\)oaSet/, 'bulk fill touches only empty fields');
});
test('route card: start position goes through usableStart and positions carry accuracy and time', () => {
  assert.equal((html.match(/myPos=\{lat:p\.coords\.latitude,lng:p\.coords\.longitude,acc:p\.coords\.accuracy,at:p\.timestamp\|\|Date\.now\(\)\}/g) || []).length, 3);
  assert.match(html, /const sp=usableStart\(myPos,Date\.now\(\)\)/);
  assert.ok(!/myPos&&Number\.isFinite\(myPos\.lat\)\?\{lat:\+myPos/.test(html), 'old unchecked start removed');
});
