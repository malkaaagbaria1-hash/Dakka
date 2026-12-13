// Unit tests for public/geo.js (no emulator, no network). Run: node tests/geo.test.mjs
import assert from 'node:assert/strict';
import * as G from '../public/geo.js';

let passed = 0;
const test = (name, fn) => { try { fn(); passed++; } catch (e) { console.error('FAIL', name); throw e; } };

// Deterministic pseudo-random generator so results are reproducible.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
// Random point at distance <= km from c (uniform in bearing/distance; enough for coverage checks).
function pointNear(c, km, rand) {
  const R = 6371, d = km * Math.sqrt(rand()) / R, brg = rand() * 2 * Math.PI;
  const la1 = c.lat * Math.PI / 180, lo1 = c.lng * Math.PI / 180;
  const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(brg));
  const lo2 = lo1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
  return { lat: la2 * 180 / Math.PI, lng: ((((lo2 * 180 / Math.PI) + 180) % 360) + 360) % 360 - 180 };
}

test('encode matches known reference vectors', () => {
  assert.equal(G.encode({ lat: 57.64911, lng: 10.40744 }, 11), 'u4pruydqqvj');
  assert.equal(G.encode({ lat: 42.6, lng: -5.6 }, 5), 'ezs42');
  assert.equal(G.encode({ lat: 32.08, lng: 34.78 }).length, G.GEOHASH_LENGTH);
});

test('decodeBounds contains the encoded point', () => {
  const p = { lat: 32.79, lng: 35.0 };
  const b = G.decodeBounds(G.encode(p, 7));
  assert.ok(p.lat >= b.latLo && p.lat <= b.latHi && p.lng >= b.lngLo && p.lng <= b.lngHi);
  assert.throws(() => G.decodeBounds('abc'), /Invalid geohash/); // 'a' is not in the alphabet
});

test('invalid coordinates are rejected everywhere', () => {
  for (const bad of [null, undefined, {}, { lat: NaN, lng: 1 }, { lat: 91, lng: 0 }, { lat: 0, lng: 181 },
    { lat: '32', lng: '35' }, { lat: Infinity, lng: 0 }, { lat: 0, lng: 0 }]) {
    assert.equal(G.validCoord(bad), false, JSON.stringify(bad));
    assert.equal(G.encode(bad), null);
    assert.equal(G.orderGeohash(bad), null);
    assert.deepEqual(G.queryBounds(bad, 15), []);
    assert.equal(G.distanceKm(bad, { lat: 32, lng: 35 }), null);
  }
});

test('radius normalisation: 0/invalid = all, clamped to max', () => {
  assert.equal(G.normalizeRadius(0), 0);
  assert.equal(G.normalizeRadius(-3), 0);
  assert.equal(G.normalizeRadius('x'), 0);
  assert.equal(G.normalizeRadius(15), 15);
  assert.equal(G.normalizeRadius(1e6), G.MAX_RADIUS_KM);
  assert.deepEqual(G.queryBounds({ lat: 32, lng: 35 }, 0), []);
  assert.equal(G.DEFAULT_RADIUS_KM, 15);
});

test('isGeohash mirrors the Security Rules pattern', () => {
  assert.ok(G.isGeohash('sv8wrqf'));
  for (const bad of ['', 'SV8', 'sv8a', 'svi', 'svl', 'svo', 'x'.repeat(13), 123, null]) assert.equal(G.isGeohash(bad), false, String(bad));
});

test('ranges are sorted, unique, non-overlapping and bounded', () => {
  for (const c of [{ lat: 32.08, lng: 34.78 }, { lat: 89.9, lng: 10 }, { lat: -89.9, lng: 10 }, { lat: 10, lng: 179.99 }, { lat: 0.001, lng: 0.001 }]) {
    for (const r of [1, 5, 15, 50, 200]) {
      const b = G.queryBounds(c, r);
      assert.ok(b.length >= 1 && b.length <= G.MAX_RANGES, `${JSON.stringify(c)} r=${r} -> ${b.length}`);
      for (let i = 1; i < b.length; i++) assert.ok(b[i - 1][1] < b[i][0], 'overlap/unsorted');
    }
  }
});

// Core correctness property: every point within the radius has a stored hash inside some range.
const coverage = (c, r, n, seed) => {
  const rand = rng(seed), b = G.queryBounds(c, r);
  for (let i = 0; i < n; i++) {
    const p = pointNear(c, r, rand);
    if (!G.validCoord(p)) continue;
    const h = G.encode(p, G.GEOHASH_LENGTH);
    assert.ok(G.inRanges(h, b), `point ${JSON.stringify(p)} (${G.distanceKm(c, p).toFixed(2)} km) hash ${h} not covered for center ${JSON.stringify(c)} r=${r}`);
  }
};

test('coverage: Israel, all radius choices', () => {
  for (const c of [{ lat: 32.08, lng: 34.78 }, { lat: 31.77, lng: 35.21 }, { lat: 32.79, lng: 34.99 }, { lat: 29.56, lng: 34.95 }])
    for (const r of [1, 5, 15, 50]) coverage(c, r, 3000, 7);
});

test('coverage: geohash cell boundaries (equator, prime meridian, cell edges)', () => {
  // Points exactly on large-cell edges, where neighbouring hashes differ in their first character.
  for (const c of [{ lat: 0.0001, lng: -0.0001 }, { lat: -0.0001, lng: 0.0001 }, { lat: 45, lng: 22.5 }, { lat: 33.75, lng: 33.75 }])
    for (const r of [1, 15, 50]) coverage(c, r, 3000, 11);
});

test('coverage: antimeridian and poles', () => {
  for (const c of [{ lat: 10, lng: 179.95 }, { lat: -10, lng: -179.95 }, { lat: 89.95, lng: 0 }, { lat: -89.95, lng: 100 }, { lat: 70, lng: -179.9 }])
    for (const r of [5, 15, 50]) coverage(c, r, 2000, 13);
});

test('coverage: randomized centres worldwide', () => {
  const rand = rng(2026);
  for (let i = 0; i < 200; i++) {
    const c = { lat: rand() * 170 - 85, lng: rand() * 360 - 180 };
    coverage(c, [1, 5, 15, 50, 200][i % 5], 300, i + 1);
  }
});

test('mergeById removes duplicates from overlapping snapshots', () => {
  const a = [{ id: '1', v: 1 }, { id: '2', v: 1 }], b = [{ id: '2', v: 2 }, { id: '3', v: 1 }, null, { v: 9 }];
  const m = G.mergeById([a, b]);
  assert.deepEqual(m.map(o => o.id).sort(), ['1', '2', '3']);
  assert.equal(m.find(o => o.id === '2').v, 2);
});

test('filterNearby: distance filter, sort, invalid/missing locations dropped', () => {
  const c = { lat: 32.08, lng: 34.78 };
  const orders = [
    { id: 'far', fromGeo: { lat: 32.79, lng: 34.99 } },   // Haifa, ~81 km
    { id: 'near', fromGeo: { lat: 32.09, lng: 34.78 } },
    { id: 'mid', fromGeo: { lat: 32.17, lng: 34.84 } },
    { id: 'none', fromGeo: null },
    { id: 'bad', fromGeo: { lat: 'x', lng: 1 } },
    { id: 'near', fromGeo: { lat: 32.09, lng: 34.78 } },   // duplicate
  ];
  assert.deepEqual(G.filterNearby(orders, c, 15).map(o => o.id), ['near', 'mid']);
  assert.deepEqual(G.filterNearby(orders, c, 0).map(o => o.id), ['near', 'mid', 'far']);
});

test('order hash comes from the rounded public location only', () => {
  const precise = { lat: 32.081234, lng: 34.781987 };
  const approx = { lat: Math.round(precise.lat * 100) / 100, lng: Math.round(precise.lng * 100) / 100 };
  const h = G.orderGeohash(approx);
  const b = G.decodeBounds(h);
  assert.ok(approx.lat >= b.latLo && approx.lat <= b.latHi && approx.lng >= b.lngLo && approx.lng <= b.lngHi);
  // A precise point passed by mistake yields exactly the hash of its rounded public location.
  assert.equal(G.orderGeohash(precise), h);
  assert.equal(G.orderGeohash({ lat: 32.0849, lng: 34.7801 }), G.orderGeohash({ lat: 32.08, lng: 34.78 }));
  assert.equal(G.encode({ lat: 32.08, lng: 34.78 }), G.orderGeohash({ lat: 32.08, lng: 34.78 }));
});

test('slack and re-subscription logic', () => {
  assert.equal(G.slackKm(15), 3);
  assert.equal(G.slackKm(5), 1);
  assert.equal(G.slackKm(50), 10);
  assert.equal(G.slackKm(0), 0);
  const q = { lat: 32.08, lng: 34.78 };
  assert.ok(G.stillCovered(q, 18, { lat: 32.09, lng: 34.78 }, 15));      // ~1.1 km move
  assert.ok(!G.stillCovered(q, 18, { lat: 32.12, lng: 34.78 }, 15));     // ~4.4 km move
  assert.ok(!G.stillCovered(q, 18, null, 15));
});

console.log(`geo.test.mjs: ${passed} tests passed`);
