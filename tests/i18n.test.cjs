// Checks that the Geohash and Smart Feed UI strings exist, are non-empty and are translated
// in all three languages (he, ar, en), with the same placeholders. Run: node tests/i18n.test.cjs
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const html = fs.readFileSync('public/index.html', 'utf8');
const start = html.indexOf('const L={'), end = html.indexOf("let LANG='ar'");
assert.ok(start > 0 && end > start, 'translation block not found');
const L = vm.runInNewContext(html.slice(start, end).replace('const L=', 'var L=') + '\nL;', {});
const KEYS = {
  geohash: ['nearMe', 'all', 'km', 'nearNote', 'nearMore', 'locOk', 'locNo'],
  route: ['rtTitle', 'rtAuto', 'rtManual', 'rtReset', 'rtResetNote', 'rtPickup', 'rtDrop', 'rtSolo', 'rtUp', 'rtDown', 'rtLeg', 'rtEta', 'rtTotal', 'rtNoPos', 'rtNoCoords', 'rtNote', 'loadFull'],
  smart: ['fmLabel', 'fmNearest', 'fmSmart', 'fmPrice', 'fmSmartHint', 'fmScore', 'bRevenue', 'bNear', 'bUrgent', 'bWaiting'],
};
const ph = s => (String(s).match(/\{[a-z]\}/g) || []).sort().join('');
let n = 0;
for (const [group, keys] of Object.entries(KEYS)) for (const k of keys) {
  for (const lang of ['he', 'ar', 'en']) {
    const v = L[lang] && L[lang][k];
    assert.ok(typeof v === 'string' && v.trim(), `${group}: missing ${lang}.${k}`);
    assert.equal(ph(v), ph(L.en[k]), `${group}: placeholders differ in ${lang}.${k}`);
    n++;
  }
  // Hebrew and Arabic must really be translated (not copied from English), except symbols-only strings.
  if (/[A-Za-z]{3}/.test(L.en[k])) { assert.notEqual(L.he[k], L.en[k], `he.${k} not translated`); assert.notEqual(L.ar[k], L.en[k], `ar.${k} not translated`); }
  assert.ok(/[֐-׿]/.test(L.he[k]) || !/[A-Za-z]{3}/.test(L.en[k]), `he.${k} has no Hebrew`);
  assert.ok(/[؀-ۿ]/.test(L.ar[k]) || !/[A-Za-z]{3}/.test(L.en[k]), `ar.${k} has no Arabic`);
}
console.log(`i18n.test.cjs: ${n} strings checked (Geohash + Smart Feed + route, he/ar/en)`);
