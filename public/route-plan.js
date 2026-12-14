// Multi-Delivery route planning (M1). Pure ES module: no network, no storage, no Firestore, no DOM.
// It only RETURNS suggestions; accepting orders is always a separate, explicit user action elsewhere.
//
// Distances here are STRAIGHT-LINE (haversine) kilometres. Times are ESTIMATES made from straight-line
// distance x roadFactor / speedKmh + a fixed service time per stop. "feasible" therefore means
// "estimated to fit the planning window", never a guaranteed delivery time.
//
// Order shape (all coordinates {lat,lng}):
//   { id, status: 'open'|'taken'|'picked', pickup, drop|null, km?, readyAt (ms), price?, solo? }
//   drop == null means the drop-off is unknown to the planner (it is not public before acceptance);
//   the order is then planned as one fused leg (pickup, then km/roadFactor of unknown direction).
import { distanceKm, validCoord } from './geo.js';

export const DEFAULTS = Object.freeze({
  maxOrders: 3,          // max orders carried at once (active + suggested)
  windowMin: 45,         // EXPERIMENTAL planning assumption: deliver within readyAt + 45 min (not a guarantee)
  bufferMin: 10,         // planning safety margin (approved experimental default, M0: buf10): plan as if the window were windowMin - bufferMin
  speedKmh: 25,          // assumed average urban speed
  serviceMin: 4,         // assumed minutes per stop (parking, handover)
  roadFactor: 1.45,      // straight-line -> road, for TIME estimates (median measured with local OSRM, dense area; see docs)
  kmFieldFactor: 1.3,    // factor the app used to compute an order's public `km` field (to recover straight-line length)
  candidateRadiusKm: 5,  // only orders whose pickup is this close to the courier or an active stop
  topK: 8,               // candidates kept after the greedy screen
  maxSuggestions: 5,
});

const opt = o => ({ ...DEFAULTS, ...(o || {}) });
const d = (a, b) => distanceKm(a, b) ?? Infinity;
const legMin = (km, o) => (km * o.roadFactor / o.speedKmh) * 60;

/** Stops still to visit for one order. Fused 'L' leg when the drop-off is unknown. */
export function stopsOf(order, o = DEFAULTS) {
  const due = Number.isFinite(order.readyAt) ? order.readyAt + (o.windowMin - (o.bufferMin || 0)) * 60000 : Infinity;
  const ready = Number.isFinite(order.readyAt) ? order.readyAt : -Infinity;
  if (order.status === 'picked') return validCoord(order.drop) ? [{ id: order.id, kind: 'D', at: order.drop, due }] : [];
  if (!validCoord(order.pickup)) return [];
  if (!validCoord(order.drop)) {
    const len = Number.isFinite(order.km) && order.km > 0 ? order.km / o.kmFieldFactor : 0;
    return [{ id: order.id, kind: 'L', at: order.pickup, ready, due, len }];
  }
  return [{ id: order.id, kind: 'P', at: order.pickup, ready }, { id: order.id, kind: 'D', at: order.drop, due }];
}

/** Walk a stop sequence: straight-line km and estimated times. Pure. */
export function evaluate(start, now, seq, o = DEFAULTS) {
  o = opt(o);
  let pos = start, t = now, km = 0, late = 0, minSlack = Infinity;
  for (const s of seq) {
    const k = d(pos, s.at); km += k; t += legMin(k, o) * 60000;
    if (s.kind === 'P' || s.kind === 'L') t = Math.max(t, s.ready);
    if (s.kind === 'L') { km += s.len; t += legMin(s.len, o) * 60000; }
    t += o.serviceMin * 60000;
    if (s.kind === 'D' || s.kind === 'L') { const slack = (s.due - t) / 60000; minSlack = Math.min(minSlack, slack); if (slack < 0) late += -slack; }
    pos = s.at; // after an 'L' leg the real position is unknown; the pickup is used as the best known point
  }
  return { km, endMs: t, lateMin: late, minSlackMin: minSlack === Infinity ? null : minSlack, feasible: late === 0, estimated: true };
}

const better = (a, b) => !b || (a.feasible !== b.feasible ? a.feasible : (a.feasible ? a.km < b.km - 1e-9 : a.lateMin < b.lateMin - 1e-9));

/** Exact pickup-and-delivery enumeration (depth-first, precedence-respecting, branch and bound). */
export function exactRoute(start, now, stops, o = DEFAULTS, feasibleOnly = false) {
  o = opt(o);
  const n = stops.length; if (!n) return { seq: [], ...evaluate(start, now, [], o), explored: 0 };
  const hasP = new Set(stops.filter(s => s.kind === 'P').map(s => s.id));
  let best = null, explored = 0; const used = new Array(n).fill(false), seq = [], picked = new Set();
  const rec = (pos, km, t, late) => {
    if (feasibleOnly && late > 0) return;                              // caller only needs feasible routes
    if (seq.length === n) { explored++; const ev = evaluate(start, now, seq, o); if (better(ev, best)) best = { seq: seq.slice(), ...ev }; return; }
    if (best && best.feasible && (km >= best.km || late > 0)) return; // bound: cannot beat a feasible best
    for (let i = 0; i < n; i++) {
      if (used[i]) continue; const s = stops[i];
      if (s.kind === 'D' && hasP.has(s.id) && !picked.has(s.id)) continue; // pickup before delivery
      const k = d(pos, s.at); let t2 = t + legMin(k, o) * 60000, l2 = late;
      if (s.kind === 'P' || s.kind === 'L') t2 = Math.max(t2, s.ready);
      if (s.kind === 'L') t2 += legMin(s.len, o) * 60000;
      t2 += o.serviceMin * 60000;
      if ((s.kind === 'D' || s.kind === 'L') && t2 > s.due) l2 += (t2 - s.due) / 60000;
      used[i] = true; seq.push(s); if (s.kind === 'P') picked.add(s.id);
      rec(s.at, km + k + (s.kind === 'L' ? s.len : 0), t2, l2);
      used[i] = false; seq.pop(); if (s.kind === 'P') picked.delete(s.id);
    }
  };
  rec(start, 0, now, 0);
  if (!best) return { seq: [], km: Infinity, feasible: false, lateMin: Infinity, minSlackMin: null, estimated: true, explored };
  return { ...best, explored };
}

/** Nearest Neighbour: always go to the closest allowed stop. Ignores deadlines while building. */
export function nearestNeighborRoute(start, now, stops, o = DEFAULTS) {
  o = opt(o);
  const left = stops.slice(), seq = [], picked = new Set(), hasP = new Set(stops.filter(s => s.kind === 'P').map(s => s.id));
  let pos = start;
  while (left.length) {
    let bi = -1, bk = Infinity;
    left.forEach((s, i) => { if (s.kind === 'D' && hasP.has(s.id) && !picked.has(s.id)) return; const k = d(pos, s.at); if (k < bk) { bk = k; bi = i; } });
    const s = left.splice(bi, 1)[0]; seq.push(s); if (s.kind === 'P') picked.add(s.id); pos = s.at;
  }
  return { seq, ...evaluate(start, now, seq, o) };
}

/** Greedy cheapest insertion of one order's stops into an existing sequence (pickup before drop). */
export function insertOrder(start, now, seq, orderStops, o = DEFAULTS) {
  o = opt(o);
  let best = null;
  if (orderStops.length === 1) {
    for (let i = 0; i <= seq.length; i++) { const s2 = [...seq.slice(0, i), orderStops[0], ...seq.slice(i)]; const ev = evaluate(start, now, s2, o); if (better(ev, best)) best = { seq: s2, ...ev }; }
  } else {
    const [p, q] = orderStops;
    for (let i = 0; i <= seq.length; i++) for (let j = i; j <= seq.length; j++) {
      const s2 = [...seq.slice(0, i), p, ...seq.slice(i, j), q, ...seq.slice(j)];
      const ev = evaluate(start, now, s2, o); if (better(ev, best)) best = { seq: s2, ...ev };
    }
  }
  return best;
}

/** Greedy insertion route: insert orders one by one (in the given order) at their cheapest position. */
export function insertionRoute(start, now, baseSeq, orders, o = DEFAULTS) {
  o = opt(o);
  let cur = { seq: baseSeq.slice(), ...evaluate(start, now, baseSeq, o) };
  for (const ord of orders) cur = insertOrder(start, now, cur.seq, stopsOf(ord, o), o);
  return cur;
}

/** Single-delivery baseline: finish active orders (best order), then each new order alone: pickup -> drop. */
export function sequentialBaseline(start, now, active, orders, o = DEFAULTS, activeSeq = null) {
  o = opt(o);
  const act = activeSeq || exactRoute(start, now, active.flatMap(a => stopsOf(a, o)), o).seq || [];
  const rest = orders.slice().sort((a, b) => (a.readyAt ?? 0) - (b.readyAt ?? 0)).flatMap(x => stopsOf(x, o));
  const seq = [...act, ...rest];
  return { seq, ...evaluate(start, now, seq, o) };
}

/** Can the courier be offered more orders at all? Never locks existing (legacy) assignments. */
export function capacityState(active, o = DEFAULTS) {
  o = opt(o);
  const n = active.length;
  if (active.some(a => a.solo)) return { canAdd: false, free: 0, reason: 'active-solo' };
  if (n >= o.maxOrders) return { canAdd: false, free: 0, reason: n > o.maxOrders ? 'over-capacity-legacy' : 'full' };
  return { canAdd: true, free: o.maxOrders - n, reason: '' };
}

function* combos(arr, k, from = 0, acc = []) {
  if (acc.length === k) { yield acc.slice(); return; }
  for (let i = from; i < arr.length; i++) { acc.push(arr[i]); yield* combos(arr, k, i + 1, acc); acc.pop(); }
}

/**
 * Suggest compatible orders for a courier. Returns suggestions only (never accepts anything).
 * courier: { pos, now }, active: orders already assigned to this courier, candidates: open orders.
 */
export function suggestBatches(courier, active, candidates, o = DEFAULTS) {
  o = opt(o);
  const cap = capacityState(active, o);
  if (!cap.canAdd || !validCoord(courier && courier.pos)) return { suggestions: [], capacity: cap };
  const now = courier.now, start = courier.pos;
  const activeIds = new Set(active.map(a => a.id));
  const anchors = [start, ...active.flatMap(a => stopsOf(a, o).map(s => s.at))];
  const baseRoute = exactRoute(start, now, active.flatMap(a => stopsOf(a, o)), o);
  const screened = [];
  for (const c of candidates) {
    if (!c || c.solo || c.status !== 'open' || activeIds.has(c.id) || !validCoord(c.pickup)) continue;
    if (Math.min(...anchors.map(a => d(a, c.pickup))) > o.candidateRadiusKm) continue;
    const ins = insertOrder(start, now, baseRoute.seq, stopsOf(c, o), o);
    if (!ins || !ins.feasible) continue;
    screened.push({ c, added: ins.km - baseRoute.km });
  }
  screened.sort((a, b) => a.added - b.added || String(a.c.id).localeCompare(String(b.c.id)));
  const top = screened.slice(0, o.topK).map(x => x.c);
  const out = [];
  for (let k = 1; k <= cap.free; k++) for (const set of combos(top, k)) {
    const r = exactRoute(start, now, [...active, ...set].flatMap(x => stopsOf(x, o)), o, true);
    if (!r.feasible) continue;
    const base = sequentialBaseline(start, now, active, set, o, baseRoute.seq);
    out.push({
      orderIds: set.map(x => x.id), route: r.seq.map(s => ({ id: s.id, kind: s.kind })),
      kmStraight: r.km, kmBaselineStraight: base.km, savingKmStraight: base.km - r.km,
      addedKmStraight: r.km - baseRoute.km, revenue: set.reduce((s, x) => s + (Number(x.price) || 0), 0),
      minSlackMin: r.minSlackMin, estimatedFeasible: true, estimated: true,
    });
  }
  out.sort((a, b) => b.savingKmStraight - a.savingKmStraight || a.addedKmStraight - b.addedKmStraight);
  return { suggestions: out.slice(0, o.maxSuggestions), capacity: cap, screened: screened.length };
}

/**
 * Live Tracking guard against cross-customer leakage: a customer may see the courier's position only while
 * the courier's NEXT stop is that customer's drop-off. Otherwise only "N stops before yours" is shown.
 * remaining: the courier's remaining stop list [{id, kind}], in the order the courier follows.
 */
export function trackingVisibility(remaining, orderId) {
  const i = (remaining || []).findIndex(s => s.id === orderId && (s.kind === 'D' || s.kind === 'L'));
  if (i < 0) return { share: false, stopsBefore: null };
  return { share: i === 0, stopsBefore: i };
}
