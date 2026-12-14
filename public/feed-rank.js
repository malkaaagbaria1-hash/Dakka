// Smart Feed: explainable ranking of open orders for couriers.
// Pure functions: no Firebase, no DOM, no network. Uses only fields already present on the
// public order document and the courier's position, so it adds no Firestore reads.
import { distanceKm, validCoord } from './geo.js';

export const FEED_MODES = ['nearest', 'smart', 'price'];
export const DEFAULT_FEED_MODE = 'nearest'; // until Smart is validated with real usage

// Initial weights (approved): revenue per km 40%, pickup proximity 30%, waiting 15%, urgency 15%.
export const WEIGHTS = Object.freeze({ revenue: 0.40, proximity: 0.30, waiting: 0.15, urgency: 0.15 });

// Normalisation constants (documented in docs/SMART-FEED.md).
export const LIMITS = Object.freeze({
  // Calibrated against the app's own suggested price (fairPrice in index.html), which pays about
  // 3-4 ₪ per km of pickup + trip: 1.5 ₪/km (well below fair) -> 0, 6 ₪/km (well above fair) -> 1.
  rpkLow: 1.5,            // ₪/km mapped to 0
  rpkHigh: 6,             // ₪/km mapped to 1
  proximityKm: 15,        // pickup distance mapped to 0 (default; the UI passes the active radius)
  waitFullMin: 60,        // waiting time mapped to 1
  urgentWindowMin: 180,   // ready time this far ahead (or more) mapped to 0; ready now or overdue -> 1
  minTotalKm: 1,          // floor for the revenue denominator
  unknownTripKm: 10,      // conservative assumption when the trip length is missing/invalid
  maxAgeMin: 7 * 24 * 60, // ignore absurd ages (bad clocks)
});

// Badge thresholds.
export const BADGE = Object.freeze({ revenuePart: 0.5, nearKm: 3, waitingMin: 15, urgentMin: 30, max: 2 });

const clamp01 = x => Math.max(0, Math.min(1, x));
const num = v => (typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN));

/** Ready time (local) from day "YYYY-MM-DD" and time "HH:MM", or null if invalid. */
export function readyAt(o) {
  if (!o || typeof o.day !== 'string' || typeof o.time !== 'string') return null;
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(o.day), t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(o.time);
  if (!d || !t) return null;
  const dt = new Date(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], 0, 0);
  // Reject rolled-over dates such as 2026-02-31.
  if (dt.getFullYear() !== +d[1] || dt.getMonth() !== +d[2] - 1 || dt.getDate() !== +d[3]) return null;
  return dt.getTime();
}

/** Raw, validated features of one order. Missing or invalid values are null. */
export function features(o, ctx = {}) {
  const now = Number.isFinite(ctx.now) ? ctx.now : Date.now();
  const hasPos = validCoord(ctx.pos);
  const proximityKm = Number.isFinite(ctx.proximityKm) && ctx.proximityKm > 0 ? ctx.proximityKm : LIMITS.proximityKm;
  const price = num(o && o.price);
  const trip = num(o && o.km);
  const pickupKm = hasPos && o && validCoord(o.fromGeo) ? distanceKm(ctx.pos, o.fromGeo) : null;
  const tripKm = Number.isFinite(trip) && trip > 0 && trip <= 1000 ? trip : null;
  const validPrice = Number.isFinite(price) && price > 0 && price <= 100000 ? price : null;
  // Unknown distances are replaced by conservative values so missing data never boosts an order.
  const pickupForRevenue = hasPos ? (pickupKm ?? proximityKm) : 0;
  const totalKm = Math.max(LIMITS.minTotalKm, pickupForRevenue + (tripKm ?? LIMITS.unknownTripKm));
  const rpk = validPrice == null ? null : validPrice / totalKm;
  const created = num(o && o.createdAt);
  const ageMin = Number.isFinite(created) && created > 0 ? Math.min(LIMITS.maxAgeMin, Math.max(0, (now - created) / 60000)) : null;
  const ready = readyAt(o);
  const minutesToReady = ready == null ? null : (ready - now) / 60000;
  return { hasPos, proximityKm, price: validPrice, pickupKm, tripKm, totalKm, rpk, ageMin, minutesToReady };
}

/** Normalised factor values in [0, 1]. proximity is null when the courier position is unknown. */
export function parts(f) {
  return {
    revenue: f.rpk == null ? 0 : clamp01((f.rpk - LIMITS.rpkLow) / (LIMITS.rpkHigh - LIMITS.rpkLow)),
    proximity: !f.hasPos ? null : f.pickupKm == null ? 0 : clamp01(1 - f.pickupKm / f.proximityKm),
    waiting: f.ageMin == null ? 0 : clamp01(f.ageMin / LIMITS.waitFullMin),
    urgency: f.minutesToReady == null ? 0 : clamp01(1 - f.minutesToReady / LIMITS.urgentWindowMin),
  };
}

/**
 * Score in [0, 1]: weighted sum of the factors. Without a courier position the proximity
 * factor is unavailable for every order, so its weight is removed and the rest re-normalised
 * (the same for all orders, so the comparison stays fair).
 */
export function scoreOrder(o, ctx = {}) {
  const f = features(o, ctx), p = parts(f);
  let sum = 0, wsum = 0;
  for (const k of Object.keys(WEIGHTS)) { if (p[k] == null) continue; sum += WEIGHTS[k] * p[k]; wsum += WEIGHTS[k]; }
  return { score: wsum ? sum / wsum : 0, parts: p, features: f };
}

/** Explanation badges (at most BADGE.max), strongest contribution first. */
export function badges(entry) {
  const { parts: p, features: f } = entry, out = [];
  if (f.rpk != null && p.revenue >= BADGE.revenuePart) out.push({ key: 'revenue', value: Math.round(f.rpk * 10) / 10, weight: WEIGHTS.revenue * p.revenue });
  if (f.pickupKm != null && f.pickupKm <= BADGE.nearKm) out.push({ key: 'near', value: Math.round(f.pickupKm * 10) / 10, weight: WEIGHTS.proximity * (p.proximity ?? 0) });
  if (f.minutesToReady != null && f.minutesToReady <= BADGE.urgentMin) out.push({ key: 'urgent', value: Math.max(0, Math.round(f.minutesToReady)), weight: WEIGHTS.urgency * p.urgency });
  if (f.ageMin != null && f.ageMin >= BADGE.waitingMin) out.push({ key: 'waiting', value: Math.round(f.ageMin), weight: WEIGHTS.waiting * p.waiting });
  return out.sort((a, b) => b.weight - a.weight).slice(0, BADGE.max);
}

const byNum = (a, b, dir = 1) => (a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : dir * (a - b));
const created = o => (Number.isFinite(num(o && o.createdAt)) ? num(o.createdAt) : 0);
const idCmp = (a, b) => String(a.order.id ?? '').localeCompare(String(b.order.id ?? ''));

/**
 * Rank orders. Returns entries { order, score, parts, features, badges } in display order.
 *  - nearest: pickup distance ascending (unknown last), then newest first. Without a courier
 *    position: newest first (the previous behaviour of the app).
 *  - price:   price descending (invalid last), then nearest.
 *  - smart:   score descending, then nearest, then oldest first (fairness), then id.
 * Never mutates the input; skips null entries and duplicate ids.
 */
export function rankOrders(orders, opts = {}) {
  const mode = FEED_MODES.includes(opts.mode) ? opts.mode : DEFAULT_FEED_MODE;
  const ctx = { pos: opts.pos, now: Number.isFinite(opts.now) ? opts.now : Date.now(), proximityKm: opts.proximityKm };
  const seen = new Set(), entries = [];
  for (const o of Array.isArray(orders) ? orders : []) {
    if (!o || typeof o !== 'object' || seen.has(o.id)) continue;
    seen.add(o.id);
    const e = { order: o, ...scoreOrder(o, ctx) };
    e.badges = badges(e);
    entries.push(e);
  }
  const newest = (a, b) => created(b.order) - created(a.order);
  const nearest = (a, b) => byNum(a.features.pickupKm, b.features.pickupKm);
  const cmp = {
    nearest: (a, b) => nearest(a, b) || newest(a, b) || idCmp(a, b),
    price: (a, b) => byNum(a.features.price, b.features.price, -1) || nearest(a, b) || newest(a, b) || idCmp(a, b),
    smart: (a, b) => (b.score - a.score) || nearest(a, b) || (created(a.order) - created(b.order)) || idCmp(a, b),
  }[mode];
  return entries.sort(cmp);
}
