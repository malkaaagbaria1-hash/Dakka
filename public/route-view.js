// Multi-Delivery M3: route for orders the courier has ALREADY ACCEPTED (option B). Pure ES module: no DOM, no network.
// - Only accepted orders (status taken/picked, courier == me). Open orders are never planned, scored or suggested here.
// - Exact coordinates come only from the order's private contact document (readable by the order's parties); the
//   public, rounded coordinates are never used. A stop without exact coordinates is listed as "unplaced".
// - Distances are STRAIGHT-LINE km; times are ESTIMATES (route-plan.js DEFAULTS). Nothing here is a guarantee.
// - Rules: pickup before delivery; a direct-delivery-only (solo) order is driven pickup -> its drop-off with no stop
//   in between, and once picked up its drop-off comes first.
import { DEFAULTS } from './route-plan.js';
import { distanceKm, validCoord } from './geo.js';

export const MAX_EXACT_STOPS = 10; // exact search up to 5 orders (legacy over-cap couriers); beyond that a greedy route
export const stopKey = s => s.id + ':' + s.kind;

// Courier position used as the route's starting point. A position is used only if it is valid, recent and precise
// enough; otherwise the estimate starts from the first stop (never from a wrong place). There is deliberately NO
// distance limit: a far but valid, fresh and precise position is real and is shown as such.
//   maxAgeMin: browsers deliver positions only on change, so an old fix may no longer be where the courier is.
//   maxAccuracyM: desktop/network (IP, Wi-Fi) fixes report accuracies of kilometres and can be far off.
export const POS_LIMITS = { maxAgeMin: 10, maxAccuracyM: 2000 };
/** -> { start: {lat,lng} | null, reason: 'ok'|'missing'|'invalid'|'stale'|'inaccurate' } */
export function usableStart(pos, now, lim = POS_LIMITS) {
  if (pos == null) return { start: null, reason: 'missing' };
  if (!validCoord(pos)) return { start: null, reason: 'invalid' };
  if (!Number.isFinite(pos.at) || now - pos.at > lim.maxAgeMin * 60000 || pos.at - now > 60000) return { start: null, reason: 'stale' };
  if (!Number.isFinite(pos.acc) || pos.acc < 0 || pos.acc > lim.maxAccuracyM) return { start: null, reason: 'inaccurate' };
  return { start: { lat: pos.lat, lng: pos.lng }, reason: 'ok' };
}

/** Local ready time from the order's day (YYYY-MM-DD) and time (HH:MM); NaN when unknown. */
export function readyAtOf(o) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.day || '') || !/^\d{2}:\d{2}$/.test(o.time || '')) return NaN;
  const [y, m, d] = o.day.split('-').map(Number), [h, mi] = o.time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi).getTime();
}

/** Stops for the courier's accepted orders. `contacts[id]` = private contact ({from,to,fromGeo,toGeo}). */
export function routeInput(orders, contacts, me, o = DEFAULTS) {
  const active = orders.filter(x => x && x.courier === me && (x.status === 'taken' || x.status === 'picked'));
  const stops = [], unplaced = [];
  for (const x of active) {
    const c = (contacts && contacts[x.id]) || {};
    const pickup = validCoord(c.fromGeo) ? { lat: c.fromGeo.lat, lng: c.fromGeo.lng } : null;
    const drop = validCoord(c.toGeo) ? { lat: c.toGeo.lat, lng: c.toGeo.lng } : null;
    const readyAt = readyAtOf(x), solo = x.solo === true;
    const due = Number.isFinite(readyAt) ? readyAt + (o.windowMin - (o.bufferMin || 0)) * 60000 : Infinity;
    const base = { id: x.id, solo, rest: x.rest || '', ready: Number.isFinite(readyAt) ? readyAt : -Infinity, due };
    const P = { ...base, kind: 'P', at: pickup, text: c.from || '' }, D = { ...base, kind: 'D', at: drop, text: c.to || '' };
    if (x.status === 'picked') (drop ? stops : unplaced).push(D);
    else if (!pickup) unplaced.push(P, D);               // where to start is unknown: keep the whole order out of the plan
    else { stops.push(P); (drop ? stops : unplaced).push(D); }
  }
  return { active, stops, unplaced };
}

/** Is this stop order allowed? Pickup before delivery; solo orders as an uninterrupted block. */
export function validSequence(seq) {
  const idx = new Map(seq.map((s, i) => [stopKey(s), i]));
  for (let i = 0; i < seq.length; i++) {
    const s = seq[i];
    if (s.kind === 'D' && idx.has(s.id + ':P') && idx.get(s.id + ':P') > i) return false;
    if (s.solo && s.kind === 'P' && idx.has(s.id + ':D') && idx.get(s.id + ':D') !== i + 1) return false;
    if (s.solo && s.kind === 'D' && !idx.has(s.id + ':P') && i !== 0) return false; // already picked up: go there first
  }
  return true;
}

const legMin = (km, o) => (km * o.roadFactor / o.speedKmh) * 60;

/** Straight-line km and estimated arrival per stop. start may be null (unknown position: estimates from stop 1). */
export function timeline(start, now, seq, o = DEFAULTS) {
  let pos = start, t = now, km = 0, late = 0; const rows = [];
  for (const s of seq) {
    const leg = pos ? (distanceKm(pos, s.at) ?? 0) : 0;
    km += leg; t += legMin(leg, o) * 60000;
    if (s.kind === 'P') t = Math.max(t, s.ready);
    const eta = t; t += o.serviceMin * 60000;
    if (s.kind === 'D' && t > s.due) late += (t - s.due) / 60000;
    rows.push({ key: stopKey(s), legKm: leg, km, eta });
    pos = s.at;
  }
  return { rows, km, endMs: t, lateMin: late, feasible: late === 0, estimated: true };
}
const better = (a, b) => !b || (a.feasible !== b.feasible ? a.feasible : (a.feasible ? a.km < b.km - 1e-9 : a.lateMin < b.lateMin - 1e-9));

/** Best allowed order (exact search; greedy beyond MAX_EXACT_STOPS). Never adds or removes stops. */
export function optimizeRoute(start, now, stops, o = DEFAULTS) {
  if (stops.length <= MAX_EXACT_STOPS) {
    let best = null; const seq = [], used = new Array(stops.length).fill(false);
    const rec = () => {
      if (seq.length === stops.length) { const ev = timeline(start, now, seq, o); if (better(ev, best)) best = { seq: seq.slice(), ...ev }; return; }
      if (best && best.feasible && timeline(start, now, seq, o).km >= best.km) return; // bound
      for (let i = 0; i < stops.length; i++) {
        if (used[i]) continue; seq.push(stops[i]);
        if (validPrefix(seq, stops)) { used[i] = true; rec(); used[i] = false; }
        seq.pop();
      }
    };
    rec();
    return best || { seq: [], ...timeline(start, now, [], o) };
  }
  // greedy: nearest allowed stop
  const left = stops.slice(), seq = []; let pos = start;
  while (left.length) {
    let bi = -1, bk = Infinity;
    left.forEach((s, i) => { seq.push(s); const ok = validPrefix(seq, stops); seq.pop(); if (!ok) return; const k = pos ? distanceKm(pos, s.at) ?? Infinity : 0; if (k < bk) { bk = k; bi = i; } });
    const s = left.splice(bi, 1)[0]; seq.push(s); pos = s.at;
  }
  return { seq, ...timeline(start, now, seq, o) };
}
// A prefix can still be completed into a valid sequence over `all`.
function validPrefix(prefix, all) {
  const inPrefix = new Set(prefix.map(stopKey)), has = new Set(all.map(stopKey));
  const i = prefix.length - 1, s = prefix[i], prev = prefix[i - 1];
  if (s.kind === 'D' && has.has(s.id + ':P') && !inPrefix.has(s.id + ':P')) return false;
  if (prev && prev.solo && prev.kind === 'P' && has.has(prev.id + ':D') && !(s.id === prev.id && s.kind === 'D')) return false;
  if (s.solo && s.kind === 'D' && !has.has(s.id + ':P') && i !== 0) return false;
  if (i > 0 && all.some(x => x.solo && x.kind === 'D' && !has.has(x.id + ':P') && !inPrefix.has(stopKey(x)))) return false; // picked solo first
  return true;
}

/** Manual reordering: move one stop up (-1) or down (+1); null when it would break a rule. */
export function moveStop(seq, i, dir) {
  const j = i + dir; if (i < 0 || j < 0 || i >= seq.length || j >= seq.length) return null;
  const next = seq.slice(); [next[i], next[j]] = [next[j], next[i]];
  return validSequence(next) ? next : null;
}

/**
 * Keeps the courier's manual order across updates. Finished stops drop out; new stops are inserted at their cheapest
 * allowed position; if the saved order cannot be kept, the optimized order is used and `reset` is reported.
 */
export function reconcileRoute(savedKeys, start, now, stops, o = DEFAULTS) {
  const optimized = optimizeRoute(start, now, stops, o);
  if (!Array.isArray(savedKeys) || !savedKeys.length) return { ...optimized, mode: 'auto', reset: false };
  const byKey = new Map(stops.map(s => [stopKey(s), s]));
  let seq = savedKeys.map(k => byKey.get(k)).filter(Boolean);
  const kept = seq.length;
  if (!kept) return { ...optimized, mode: 'auto', reset: false };
  const missing = stops.filter(s => !seq.includes(s));
  for (const id of [...new Set(missing.map(s => s.id))]) {
    const group = missing.filter(s => s.id === id).sort((a, b) => (a.kind === 'P' ? -1 : 1));
    let best = null;
    const tryIt = cand => { if (!validSequence(cand)) return; const ev = timeline(start, now, cand, o); if (better(ev, best)) best = { seq: cand, ...ev }; };
    if (group.length === 1) for (let i = 0; i <= seq.length; i++) tryIt([...seq.slice(0, i), group[0], ...seq.slice(i)]);
    else for (let i = 0; i <= seq.length; i++) for (let j = i; j <= seq.length; j++) tryIt([...seq.slice(0, i), group[0], ...seq.slice(i, j), group[1], ...seq.slice(j)]);
    if (!best) return { ...optimized, mode: 'auto', reset: true };
    seq = best.seq;
  }
  if (!validSequence(seq)) return { ...optimized, mode: 'auto', reset: true };
  return { seq, ...timeline(start, now, seq, o), mode: 'manual', reset: false };
}

/** Navigation target for one stop: the private address text when present, else the exact coordinates. */
export function navTarget(s) {
  if (s.text) return { q: s.text };
  if (validCoord(s.at)) return { ll: s.at.lat.toFixed(6) + ',' + s.at.lng.toFixed(6) };
  return null;
}
export function navLinks(s) {
  const t = navTarget(s); if (!t) return null;
  const dest = t.q ? encodeURIComponent(t.q) : t.ll;
  return {
    waze: 'https://waze.com/ul?' + (t.q ? 'q=' + dest : 'll=' + dest) + '&navigate=yes',
    gmaps: 'https://www.google.com/maps/dir/?api=1&destination=' + dest + '&travelmode=driving',
  };
}
