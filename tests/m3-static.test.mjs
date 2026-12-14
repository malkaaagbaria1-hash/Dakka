// Static guards for Multi-Delivery M3 (option B): no suggestions or bulk acceptance for open orders in the app,
// the route module stays pure, and the test-only hook cannot run on a real host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync('public/index.html', 'utf8');
const db = readFileSync('public/db.js', 'utf8');
const rv = readFileSync('public/route-view.js', 'utf8');
const code = rv.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

test('the app never suggests, scores or bulk-accepts open orders', () => {
  for (const name of ['suggestBatches', 'capacityState', 'sequentialBaseline', 'insertionRoute']) assert.ok(!html.includes(name), `index.html uses ${name}`);
  for (const name of ['takeMany', 'takeBatch', 'acceptAll', 'bulkTake']) { assert.ok(!html.includes(name), name); assert.ok(!db.includes(name), name); }
  const takes = html.match(/data-take=/g) || [];
  assert.equal(takes.length, 1, 'a single accept button, in the open-order card template (one order per tap)');
});
test('route module: only accepted orders, no network, storage, DOM or Firestore', () => {
  const imports = [...code.matchAll(/^import .* from '([^']+)'/gm)].map(m => m[1]).sort();
  assert.deepEqual(imports, ['./geo.js', './route-plan.js']);
  for (const w of ['fetch(', 'localStorage', 'document.', 'firebase', 'XMLHttpRequest', 'navigator.']) assert.ok(!code.includes(w), w);
  assert.match(code, /x\.status === 'taken' \|\| x\.status === 'picked'/);
  assert.ok(!/status === 'open'/.test(code));
});
test('route panel: exact coordinates only from private contacts; estimates labelled', () => {
  assert.match(html, /routeInput\(allOrders\(\),contacts,me,RT_OPTS\)/);
  assert.match(html, /data-rt-estimate/);
  assert.match(html, /active\.length<2\)\{el\.hidden=true/); // single delivery: no route panel
});
test('location sharing requires a verified single-order list', () => {
  assert.match(html, /if\(cur\.length!==1\|\|!verifiedLoad\|\|verifiedLoad\.length!==1\|\|verifiedLoad\[0\]!==cur\[0\]\.id\)return;/);
});
test('test hook exists only on local emulator pages', () => {
  assert.match(db, /const testHook = localTest \?/);
  assert.match(db, /const localTest = \['localhost', '127\.0\.0\.1'\]\.includes\(location\.hostname\)/);
});
