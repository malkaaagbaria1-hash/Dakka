// Static guards for the single-order location privacy client: sharing only with a server-verified list,
// and the test-only pause points can only run on local emulator pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync('public/index.html', 'utf8'), db = readFileSync('public/db.js', 'utf8'), rules = readFileSync('firestore.rules', 'utf8');

test('location sharing requires a verified single-order list', () => {
  assert.match(html, /if\(cur\.length!==1\|\|!verifiedLoad\|\|verifiedLoad\.length!==1\|\|verifiedLoad\[0\]!==cur\[0\]\.id\)return;/);
  assert.match(html, /verifiedLoad=null;api\.syncLoad\(\)\.then\(v=>/);
});
test('syncLoad verifies with a fresh server query after writing', () => {
  const body = db.slice(db.indexOf('async syncLoad()'), db.indexOf('async step('));
  assert.ok(body.indexOf('fs.setDoc(loadRef()') < body.lastIndexOf('await activeNow()'), 're-query after the write');
  assert.match(body, /return same\(cur, act\) \? cur : null;/);
});
test('private live position needs a single-order list in every phase', () => {
  assert.match(rules, /function liveAllowed\(id\)\s*\{ return onlyActive\(id\); \}/);
});
test('test pause points exist only on local emulator pages', () => {
  assert.match(db, /const testHook = localTest \?/);
  assert.match(db, /const localTest = \['localhost', '127\.0\.0\.1'\]\.includes\(location\.hostname\)/);
});
