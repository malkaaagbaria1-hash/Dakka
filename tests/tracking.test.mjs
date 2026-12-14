// Unit tests for public/tracking.js. Run: node tests/tracking.test.mjs
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import * as T from '../public/tracking.js';

let passed = 0;
const test = (name, fn) => { try { fn(); passed++; } catch (e) { console.error('FAIL', name); throw e; } };

test('tokens: 22 base64url chars, 128 bits, no collisions in 100k', () => {
  const seen = new Set();
  for (let i = 0; i < 100000; i++) { const t = T.newToken(webcrypto); assert.ok(T.TOKEN_RE.test(t), t); seen.add(t); }
  assert.equal(seen.size, 100000);
  assert.equal(T.TOKEN_BYTES * 8, 128);
  // Character distribution is roughly uniform (sanity check of the encoding, not a proof of randomness).
  const counts = {}; for (const t of [...seen].slice(0, 20000)) for (const ch of t.slice(0, 21)) counts[ch] = (counts[ch] || 0) + 1;
  const vals = Object.values(counts); assert.equal(vals.length, 64);
  assert.ok(Math.max(...vals) / Math.min(...vals) < 1.3);
});

test('isToken rejects anything else', () => {
  for (const bad of ['', 'abc', 'x'.repeat(21), 'x'.repeat(23), 'a'.repeat(21) + '=', 'a'.repeat(21) + '/', null, 12345, '<script>alert(1)</sc']) assert.equal(T.isToken(bad), false, String(bad));
});

test('ttl: default 6 h, max 24 h', () => {
  assert.equal(T.ttlHours(undefined), 6); assert.equal(T.ttlHours('x'), 6); assert.equal(T.ttlHours(-1), 6);
  assert.equal(T.ttlHours(3), 3); assert.equal(T.ttlHours(100), 24);
});

test('coarsen snaps to the 200 m grid accepted by the rules', () => {
  for (let i = 0; i < 20000; i++) {
    const p = { lat: -89 + Math.random() * 178, lng: -179 + Math.random() * 358 }, c = T.coarsen(p);
    assert.ok(T.onGrid(c.lat) && T.onGrid(c.lng), JSON.stringify(c));
    assert.ok(Math.abs(c.lat - p.lat) <= 0.001 + 1e-9 && Math.abs(c.lng - p.lng) <= 0.001 + 1e-9);
  }
  for (const bad of [null, {}, { lat: NaN, lng: 1 }, { lat: 91, lng: 0 }, { lat: '32', lng: '35' }]) assert.equal(T.coarsen(bad), null);
  assert.equal(T.onGrid(32.0801), false);
});

test('publicState maps only the three active statuses', () => {
  assert.equal(T.publicState('open'), 'waiting'); assert.equal(T.publicState('taken'), 'assigned'); assert.equal(T.publicState('picked'), 'onway');
  for (const s of ['delivered', 'cancelled', undefined, 'x']) assert.equal(T.publicState(s), 'ended');
});

test('links keep the token in the fragment; parsing is strict', () => {
  const t = T.newToken(webcrypto), url = T.buildLink('https://example.test/', t, 'ar');
  assert.equal(url, `https://example.test/track.html#t=${t}&l=ar`);
  assert.ok(!new URL(url).search && new URL(url).hash.includes(t));
  assert.deepEqual(T.parseFragment(new URL(url).hash), { token: t, lang: 'ar' });
  assert.deepEqual(T.parseFragment('#t=<img src=x onerror=alert(1)>&l=xx'), { token: null, lang: null });
  assert.deepEqual(T.parseFragment(undefined), { token: null, lang: null });
  assert.throws(() => T.buildLink('https://x', 'bad', 'he'));
});

test('viewState never exposes a position unless onway, fresh, on grid and not expired', () => {
  const now = Date.now(), base = { status: 'onway', pos: { lat: 32.08, lng: 34.78 }, posAt: now - 10000, expiresAt: now + 3600e3 };
  assert.deepEqual(T.viewState(base, now, null).pos, { lat: 32.08, lng: 34.78 });
  assert.equal(T.viewState(base, now, { code: 'permission-denied' }).pos, null);
  assert.equal(T.viewState(base, now, { code: 'permission-denied' }).kind, 'unavailable');
  assert.equal(T.viewState({ ...base, expiresAt: now - 1 }, now, null).pos, null);           // local timer
  assert.equal(T.viewState({ ...base, posAt: now - 10 * 60000 }, now, null).pos, null);      // stale
  assert.equal(T.viewState({ ...base, pos: { lat: 32.0801, lng: 34.78 } }, now, null).pos, null); // precise
  assert.equal(T.viewState({ ...base, status: 'assigned' }, now, null).pos, null);
  assert.equal(T.viewState({ ...base, status: 'ended' }, now, null).kind, 'ended');
  assert.equal(T.viewState({ ...base, status: 'weird' }, now, null).kind, 'ended');
  assert.equal(T.viewState(null, now, null).kind, 'unavailable');
});

test('page strings exist in he/ar/en with identical placeholders', () => {
  const keys = Object.keys(T.STRINGS.en);
  for (const l of ['he', 'ar']) {
    assert.deepEqual(Object.keys(T.STRINGS[l]).sort(), [...keys].sort());
    for (const k of keys) assert.equal((T.STRINGS[l][k].match(/\{[a-z]\}/g) || []).join(), (T.STRINGS.en[k].match(/\{[a-z]\}/g) || []).join(), `${l}.${k}`);
  }
});

console.log(`tracking.test.mjs: ${passed} tests passed`);
