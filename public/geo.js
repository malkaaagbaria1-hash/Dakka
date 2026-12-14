// Geohash helpers for nearby-order queries. Pure functions: no Firebase, no DOM.
// Used by db.js (browser) and by tests/geo.test.mjs (Node).
//
// Privacy: the stored hash is computed ONLY from the public, already-rounded
// order location (orders/{id}.fromGeo, 0.01°), so it never reveals more than
// what the public document already exposes.

export const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
export const GEOHASH_LENGTH = 7;          // stored length (~153 m cells, finer than the 0.01° rounding)
export const DEFAULT_RADIUS_KM = 15;
export const RADIUS_CHOICES = [5, 15, 50, 0]; // 0 = all orders (no geographic filter)
export const MAX_RADIUS_KM = 200;
export const MAX_RANGES = 9;
const EARTH_RADIUS_KM = 6371;             // same constant as distKm() in index.html
const KM_PER_DEG_LAT = 110.574;           // minimum value (equator) -> conservative boxes
const KM_PER_DEG_LNG_EQ = 111.320;
const MAX_BITS = GEOHASH_LENGTH * 5;

/** A usable coordinate: finite numbers in range. (0,0) is rejected as a typical failed-geocode default. */
export function validCoord(p) {
  return !!p && typeof p === 'object'
    && Number.isFinite(p.lat) && Number.isFinite(p.lng)
    && p.lat >= -90 && p.lat <= 90 && p.lng >= -180 && p.lng <= 180
    && !(p.lat === 0 && p.lng === 0);
}

/** Normalise a radius choice: 0 means "all"; anything else is clamped to (0, MAX_RADIUS_KM]. */
export function normalizeRadius(r) {
  const n = Number(r);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, MAX_RADIUS_KM);
}

/** Great-circle distance in km (haversine), or null for invalid input. */
export function distanceKm(a, b) {
  if (!validCoord(a) || !validCoord(b)) return null;
  const r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Interleaved geohash bits, longitude first (standard geohash).
function bitsOf(lat, lng, nBits) {
  let latLo = -90, latHi = 90, lngLo = -180, lngHi = 180;
  const out = [];
  for (let i = 0; i < nBits; i++) {
    if (i % 2 === 0) { const m = (lngLo + lngHi) / 2; if (lng >= m) { out.push(1); lngLo = m; } else { out.push(0); lngHi = m; } }
    else { const m = (latLo + latHi) / 2; if (lat >= m) { out.push(1); latLo = m; } else { out.push(0); latHi = m; } }
  }
  return out;
}

/** Standard geohash string. Returns null for invalid coordinates. */
export function encode(p, length = GEOHASH_LENGTH) {
  if (!validCoord(p)) return null;
  const len = Math.max(1, Math.min(12, Math.floor(length)));
  const bits = bitsOf(p.lat, p.lng, len * 5);
  let s = '';
  for (let i = 0; i < bits.length; i += 5) {
    let v = 0; for (let j = 0; j < 5; j++) v = (v << 1) | bits[i + j];
    s += BASE32[v];
  }
  return s;
}

/** Decode a geohash to its cell bounds. Throws on invalid characters. */
export function decodeBounds(hash) {
  let latLo = -90, latHi = 90, lngLo = -180, lngHi = 180, even = true;
  for (const ch of String(hash)) {
    const v = BASE32.indexOf(ch);
    if (v < 0) throw new Error('Invalid geohash');
    for (let b = 4; b >= 0; b--) {
      const bit = (v >> b) & 1;
      if (even) { const m = (lngLo + lngHi) / 2; if (bit) lngLo = m; else lngHi = m; }
      else { const m = (latLo + latHi) / 2; if (bit) latLo = m; else latHi = m; }
      even = !even;
    }
  }
  return { latLo, latHi, lngLo, lngHi };
}

/** True if s is a syntactically valid stored geohash (same check as firestore.rules). */
export function isGeohash(s) {
  return typeof s === 'string' && /^[0-9b-hjkmnp-z]{1,12}$/.test(s);
}

/** Same 0.01° rounding db.js applies to the public fromGeo. */
export const roundPublic = p => validCoord(p) ? { lat: Math.round(p.lat * 100) / 100, lng: Math.round(p.lng * 100) / 100 } : null;

/**
 * Hash to store on a public order. Always re-rounds to 0.01° first, so even if a
 * precise location is passed by mistake the hash reveals no more than fromGeo.
 */
export function orderGeohash(fromGeo) {
  const p = roundPublic(fromGeo);
  return p && validCoord(p) ? encode(p, GEOHASH_LENGTH) : null;
}

const wrapLng = x => ((((x + 180) % 360) + 360) % 360) - 180;
const clampLat = x => Math.max(-90, Math.min(90, x));
const lngDegFor = (km, lat) => {
  const c = Math.cos(lat * Math.PI / 180);
  return c < 1e-9 ? 360 : Math.min(360, km / (KM_PER_DEG_LNG_EQ * c));
};

// How many geohash bits give cells at least as large as the radius (so a 3x3 neighbourhood covers the circle).
function bitsForRadius(lat, km) {
  const latDelta = km / KM_PER_DEG_LAT;
  const latBits = Math.max(1, Math.floor(Math.log2(180 / latDelta)));
  const latN = clampLat(lat + latDelta), latS = clampLat(lat - latDelta);
  const lngBits = Math.max(1, Math.floor(Math.log2(360 / Math.max(lngDegFor(km, latN), lngDegFor(km, latS)))));
  return Math.max(1, Math.min(latBits * 2, lngBits * 2 - 1, MAX_BITS));
}

// [start, end] string range containing every stored hash whose first nBits equal those of p.
function rangeFor(lat, lng, nBits) {
  const bits = bitsOf(lat, lng, nBits);
  const full = Math.floor(nBits / 5), rem = nBits % 5;
  let prefix = '';
  for (let i = 0; i < full * 5; i += 5) {
    let v = 0; for (let j = 0; j < 5; j++) v = (v << 1) | bits[i + j];
    prefix += BASE32[v];
  }
  if (!rem) return [prefix, prefix + '~'];
  let v = 0; for (let j = 0; j < rem; j++) v = (v << 1) | bits[full * 5 + j];
  const lo = v << (5 - rem), hi = lo + (1 << (5 - rem)) - 1;
  return [prefix + BASE32[lo], prefix + BASE32[hi] + '~'];
}

/**
 * Geohash ranges whose union covers every point within radiusKm of center.
 * Returns [] for invalid input (caller falls back to "all orders").
 * Ranges are unique, sorted and non-overlapping, at most MAX_RANGES.
 */
export function queryBounds(center, radiusKm) {
  const km = normalizeRadius(radiusKm);
  if (!validCoord(center) || !km) return [];
  const bits = bitsForRadius(center.lat, km);
  const dLat = km / KM_PER_DEG_LAT;
  const dLng = Math.max(lngDegFor(km, clampLat(center.lat + dLat)), lngDegFor(km, clampLat(center.lat - dLat)));
  const pts = [];
  for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
    pts.push([clampLat(center.lat + a * dLat), wrapLng(center.lng + b * Math.min(dLng, 180))]);
  }
  const seen = new Map();
  for (const [la, ln] of pts) { const r = rangeFor(la, ln, bits); seen.set(r[0], r); }
  const sorted = [...seen.values()].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  // Drop ranges fully contained in a previous one (possible near the poles / with wide boxes).
  const out = [];
  for (const r of sorted) { const last = out[out.length - 1]; if (last && r[0] >= last[0] && r[1] <= last[1]) continue; out.push(r); }
  return out.slice(0, MAX_RANGES);
}

/** True if the stored hash h falls in one of the ranges. */
export function inRanges(h, ranges) {
  return isGeohash(h) && ranges.some(([s, e]) => h >= s && h <= e);
}

/** Merge several snapshot result lists into one list without duplicates (by id, last wins). */
export function mergeById(lists) {
  const m = new Map();
  for (const list of lists) for (const o of list || []) if (o && o.id) m.set(o.id, o);
  return [...m.values()];
}

/** Keep orders whose public location is within radiusKm of center, nearest first. */
export function filterNearby(orders, center, radiusKm) {
  const km = normalizeRadius(radiusKm);
  return mergeById([orders])
    .map(o => ({ o, d: distanceKm(center, o.fromGeo) }))
    .filter(x => x.d != null && (!km || x.d <= km))
    .sort((a, b) => a.d - b.d)
    .map(x => x.o);
}

/**
 * Extra radius queried beyond what is displayed, so small courier movements
 * do not require new queries (each new query re-reads its documents).
 */
export function slackKm(radiusKm) {
  const km = normalizeRadius(radiusKm);
  return km ? Math.min(10, Math.max(1, km * 0.2)) : 0;
}

/**
 * Whether an active nearby subscription (queried at queryCenter with queryRadius)
 * still covers every order within displayRadius of the courier's current position.
 * Triangle inequality: covered iff distance(queryCenter, pos) + displayRadius <= queryRadius.
 */
export function stillCovered(queryCenter, queryRadius, pos, displayRadius) {
  const d = distanceKm(queryCenter, pos);
  return d != null && d + normalizeRadius(displayRadius) <= queryRadius + 1e-9;
}
