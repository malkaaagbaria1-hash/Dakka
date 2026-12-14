// Checks the Live Tracking Link strings of the app (index.html) in he/ar/en. Run: node tests/i18n-tracking.test.cjs
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const html = fs.readFileSync('public/index.html', 'utf8');
const start = html.indexOf('const L={'), end = html.indexOf("let LANG='ar'");
assert.ok(start > 0 && end > start, 'translation block not found');
const L = vm.runInNewContext(html.slice(start, end).replace('const L=', 'var L=') + '\nL;', {});
const keys = ['tlShare', 'tlTitle', 'tlNone', 'tlActive', 'tlCreate', 'tlNew', 'tlCopy', 'tlCopied', 'tlWa', 'tlNative', 'tlRevoke', 'tlRevoked', 'tlClose', 'tlPrivacy', 'tlWaMsg', 'tlCourierNote'];
const ph = s => (String(s).match(/\{[a-z]\}/g) || []).sort().join('');
let n = 0;
for (const k of keys) {
  for (const l of ['he', 'ar', 'en']) { assert.ok(typeof L[l][k] === 'string' && L[l][k].trim(), `missing ${l}.${k}`); assert.equal(ph(L[l][k]), ph(L.en[k]), `placeholders ${l}.${k}`); n++; }
  assert.ok(/[֐-׿]/.test(L.he[k]), `he.${k} not Hebrew`); assert.ok(/[؀-ۿ]/.test(L.ar[k]), `ar.${k} not Arabic`);
}
console.log(`i18n-tracking.test.cjs: ${n} strings checked (he/ar/en)`);
