# Multi-Delivery — M0 (benchmark) and M1 (route planning)

Status: **M0 and M1 only.** No Firestore rules, UI or tracking code was changed. Work is on the local branch
`feature/multi-delivery`, based on the local integration branch `integration/local-34-37` (main + #34/#35 + #36 + #37).
Nothing is pushed or merged. No paid service; the only routing engine used is a **local** OSRM with synthetic points.

## What was built
| File | Purpose |
|---|---|
| `public/route-plan.js` | Pure planner (no network/storage/Firestore/DOM; imports only `geo.js`): exact pickup-and-delivery enumeration, Nearest Neighbour, Greedy insertion, single-delivery baseline, capacity state, `suggestBatches()` (returns suggestions only — never accepts), `trackingVisibility()` |
| `tests/route-plan.test.mjs` | 13 tests, incl. exact = independent brute force on 300 random instances, precedence, deadline, capacity, solo, legacy couriers, determinism, performance, module isolation |
| `tests/bench/md-bench.mjs` | M0 benchmark (`npm run bench:md`): 1,000 single-courier scenarios × 3 information levels × approaches, plus a 3-courier VRP experiment |
| `tests/bench/md-make-points.mjs` | Builds `tests/fixtures/md-points.json` once with local OSRM: synthetic on-road points, measured road/straight factors and free-flow speeds |
| `tests/bench/md-road.mjs` | Road-distance check of the straight-line results with local OSRM (refuses non-local servers) |

## Method
- **Synthetic world:** 3 area types (dense ≈ Tel Aviv, medium ≈ Haifa, rural ≈ Galilee). Points are random coordinates
  snapped (≤ 150 m) to the road network by a local OSRM — no addresses, no real data. 0–2 active orders per courier,
  5–15 open orders, ready times now…+40 min, 10% of open orders "direct delivery only", prices from the app's `fairPrice`.
- **Information levels about a candidate's drop-off** (Q1): `none` (today's public data: pickup rounded to 0.01° + `km`),
  `area` (geohash-5 cell centre, ≈ 4.9 × 4.9 km), `exact` (reference only). Planning uses only that information; every
  result is then **re-evaluated on the true coordinates**.
- **Approaches:** NN (nearest pickups, nearest-neighbour route), Greedy (cheapest insertion, one pass), Exact (greedy
  screen to top 8, then every combination routed by exact enumeration), VRP (central multi-courier optimum, offline only).
- **Baseline:** today's single-delivery workflow — finish active orders, then each new order alone (pickup → drop-off).
- **Deadline (Q2):** ready time + 45 min, an **experimental planning assumption, not a delivery guarantee**. Planning
  model: 25 km/h on road km, road factor 1.45, 4 min per stop. Optional planning buffer (10 / 15 min).
- **"MC met"** (Monte Carlo, 100 runs per route): measured road factors and free-flow speeds per area (local OSRM),
  **assumed** traffic slowdown ×1.0–1.8 and 2–8 min per stop. It estimates how often the window would be met; it is a
  model, not a measurement of real deliveries.
- Distances are **straight-line** unless labelled *road*. 95% intervals are bootstrap intervals of the mean.

## Results (1,000 scenarios; "offered" = share of couriers with free capacity who get a suggestion)
| Information / approach | Offered | Mean straight-line saving [95% CI] | Median | Worse than single | MC met: batch / single (same orders) | ₪ per straight km: batch / single |
|---|---|---|---|---|---|---|
| none / NN | 2.9% | 7.3% [−4.0–17.8] | 3.5% | 11 of 29 | 29% / 49% | 4.22 / 3.85 |
| none / Greedy | 12.4% | 14.2% [10.8–17.6] | 14.6% | 28 of 124 | 29% / 54% | 4.17 / 3.56 |
| none / Exact | 28.3% | 7.9% [5.8–10.1] | 8.2% | 89 of 283 | 22% / 35% | 4.49 / 4.09 |
| area / NN | 12.2% | 35.3% [32.2–38.3] | 38.7% | 1 of 122 | 62% / 48% | 8.03 / 4.93 |
| area / Greedy | 44.2% | 29.4% [27.7–31.1] | 31.6% | 23 of 442 | 46% / 43% | 6.86 / 4.55 |
| area / Exact | 49.9% | 35.4% [33.9–37.0] | 37.5% | 11 of 499 | 43% / 21% | 6.94 / 4.16 |
| exact / NN | 13.2% | 34.2% [31.2–37.1] | 36.2% | 2 of 132 | 73% / 55% | 7.79 / 4.87 |
| exact / Greedy | 44.8% | 34.9% [33.2–36.5] | 36.8% | 3 of 448 | 64% / 49% | 7.55 / 4.63 |
| exact / Exact | 50.1% | 41.0% [39.7–42.3] | 42.2% | 2 of 501 | 59% / 22% | 7.70 / 4.18 |
| area / Exact + 10 min buffer | 29.1% | 29.0% [27.1–31.1] | 29.7% | 15 of 291 | **71% / 42%** | 7.29 / 4.83 |
| exact / Exact + 10 min buffer | 29.0% | 36.9% [35.0–38.7] | 38.8% | 3 of 290 | **93% / 51%** | 8.57 / 5.03 |
| exact / Exact + 15 min buffer | 14.8% | 33.6% [31.1–35.8] | 33.2% | 0 of 148 | 98% / 74% | 8.99 / 5.66 |

By area (Exact, `area` information): offered 76% dense, 63% medium, 11% rural; mean saving 34.2% / 36.3% / 38.7%.

**Findings**
1. **Without any drop-off information batching is harmful**: small savings, up to a third of suggestions are longer than
   single delivery on the true map, and the window is met *less* often than single delivery. Do not offer batches with
   today's public data.
2. **A coarse area (geohash-5) recovers most of the benefit** (35.4% vs 41.0% with exact data). Publishing it is a
   privacy decision and is **not** done (Q1: needs separate approval and a privacy review). Alternatives to evaluate in
   that review: showing the area only to couriers already near the pickup, or only after a first acceptance.
3. **Without a buffer, routes are planned to the edge of the estimated window** and are fragile (MC 43–59%). A
   **10-minute buffer** keeps ~29–37% saving and raises MC to 71–93%, above the single-delivery baseline on the same
   orders (42–51%) — the baseline itself often misses 45 min when orders are done one after another.
4. Exact enumeration gives the best savings; Greedy is close and cheaper; NN finds few batches. VRP: see below.
5. Revenue per order is unchanged (prices are set by senders); revenue per straight-line km is higher for batches.

### Straight-line vs road (local OSRM, 147 of 149 sampled routes; 2 dropped: a point > 250 m from a road)
| Scope | Saving, straight-line | Saving, road | Road km saved (mean) |
|---|---|---|---|
| all | 42.3% | **35.4%** (median 36.2%) | 11.8 |
| dense / medium / rural | 43.1 / 42.2 / 41.4% | 37.7 / 32.3 / 36.1% | 9.5 / 11.4 / 14.8 |

- Straight-line **overstates** the saving by a median of 6.7 points; road saving was negative in 2/147 routes.
- Road/straight factor per route leg: p10 1.31, median 1.81, p90 3.37. On random point pairs: median 1.44 (dense),
  1.68 (medium), 1.74 (rural). **The app's 1.3 (used for `km` and `fairPrice`) underestimates road distance.**
- OSRM is free-flow (no traffic) and car profile; real courier routes (scooters, shortcuts) differ.

### Compute performance (`suggestBatches`, synthetic, 200 runs each)
| Environment | 15 candidates: median / p95 / max | 40 candidates: median / p95 / max |
|---|---|---|
| Node (bench, all approaches) | Exact: 0.08 / 0.96 / 2.1 ms | — |
| Headless Edge, CPU ×1 | 0.6 / 3.0 / 7.9 ms | 0.7 / 1.8 / 2.6 ms |
| Headless Edge, CPU ×4 | 1.0 / 11.0 / 16.3 ms | 2.4 / 11.6 / 19.1 ms |
| Headless Edge, CPU ×6 (slow phone) | 1.2 / 13.6 / 22.1 ms | 3.0 / 16.7 / 31.3 ms |

Two optimisations were needed to meet < 50 ms at ×6 (before: p95 54 ms, max 87 ms): caching the active route, and a
feasible-only search with incremental time pruning (results verified identical: same benchmark output, brute-force tests).

### VRP (central dispatch) — upper bound only
200 scenarios, 3 couriers, up to 6 open orders; 81 had a feasible central plan. Mean total straight-line km:
single-only 36.4, decentralised suggestions 35.4 (−2.9% [1.8–4.1]), **central VRP optimum 29.5 (−18.5% [15.6–21.4])**,
16–38 ms per instance (exhaustive, grows as 3ⁿ). Central VRP would need a server (Functions/Blaze) and would assign
orders without the courier choosing — excluded by the requirements. Caveat: the single and decentralised totals ignore
deadline feasibility while the central plan must meet it, so the comparison is biased *against* VRP.

## Firestore transactions and rule limits (prototype, scratch only — not in the repo)
A prototype of the integration rules plus a `loads/{uid}` capacity document (`ids` ≤ 3, `solo`) and a capacity check in
the take rule was tested in an isolated emulator project (`demo-md-proto-*`). **The repo's `firestore.rules` is unchanged.**

| Check | Strict mode | Transitional mode |
|---|---|---|
| Batch of 2, then 3rd order (total 3) | allowed | allowed |
| 4th order | denied | denied |
| Batch containing an already-taken order | denied, nothing written (atomic) | same |
| Two couriers, overlapping batches at the same time | exactly one wins, no partial batch | same |
| Solo order with another / forged `solo=false` / another order while solo is active | denied | denied |
| Solo order alone | allowed | allowed |
| Drop own active orders from `loads`, add someone else's order, read/write another courier's `loads` | denied | denied |
| Release a slot after delivery, then take again | allowed | allowed |
| **Old client** (single take, no `loads`) | **denied** | allowed — **capacity not enforced** (4th take succeeded) |
| Courier with 4 legacy active orders progresses them | allowed | allowed |

- **Access-call limit:** official limits are 10 `get/exists/getAfter` per document operation and 20 per transaction or
  batch ([quotas](https://firebase.google.com/docs/firestore/quotas)). Measured in the emulator: a batch touching
  users + blocked + 18 order documents (= 20) was allowed; 19 orders (= 21) was denied. A 3-order batch with the
  prototype needs ≈ 6–9 distinct documents — well inside the limit. Transactions allow 500 writes; a batch writes ≤ 7.
- **Legacy compatibility:** strict mode breaks every old client (including single-order acceptance) until it updates;
  transitional mode keeps old clients working but lets them bypass the cap. Rules cannot check that a newly created
  `loads` lists *all* existing active orders (no queries in rules) — a residual first-creation bypass.
- **Recommended path (for decision before M2):** ship the client that writes `loads` first under transitional rules,
  deny the legacy path for `solo` orders (so "direct delivery only" is always enforced), then switch to strict after a
  forced client update. Single-order acceptance becomes "a batch of one" — same transaction, same UI.

## Live Tracking: cross-customer location leakage
> **Update (M2):** fixed differently from the plan below: positions only while the order is the courier's only
> active order, enforced by the rules, no next-stop state trusted. See [LOCATION-PRIVACY.md](LOCATION-PRIVACY.md) and [MULTI-DELIVERY-M2.md](MULTI-DELIVERY-M2.md).

- **Existing issue, found in the integration branch:** `syncLive()` publishes the courier's position to *every* order in
  `picked` status (`shareTrack`) and to every active order (`setLive`) — `public/index.html` (position watch loop).
  With two picked orders, customer A can watch the courier drive to customer B. This is possible **today** (no cap).
- **Planned fix (M4, not implemented):** publish only for the order whose drop-off is the courier's **next stop**
  (`trackingVisibility()` in `route-plan.js`, tested); other customers see "N stops before yours" without a position.
  The same rule should be applied to `setLive` for senders.

## Compatibility
- Integration branch (main + #34–#37): `npm test` passed (geo 14, feed-rank 14, tracking 8, order-parse 20, route-plan
  13, i18n), rules tests passed (roles; geohash 14/14; tracking 56/56; isolated project).
- Planner handles existing assignments: `taken` orders need pickup + drop-off, `picked` only drop-off; couriers already
  above 3 active orders (legacy) get no suggestions and are never blocked from finishing their work.
- Smart Feed weights, Geohash queries, Order Assistant and the single-delivery flow are untouched.

## Limitations
- Single author wrote the generator, the planner and the benchmark; parameters (buffer, top-K) were chosen on the same
  synthetic data. Real order patterns, real traffic and courier behaviour are not modelled.
- Monte Carlo speeds/stop times partly assumed; OSRM is free-flow car routing. MC "met" is not a real-world guarantee.
- The 45-minute window is an experimental assumption; the app has no delivery-deadline field.
- Rural results rest on few batches (11–42 per variant); intervals are wide.
- Fleet experiment: small instances (≤ 6 orders, 3 couriers) only.

## Decisions needed before M2 (rules) and M3 (UI)
> Decided on 2026-12-14; implementation in [MULTI-DELIVERY-M2.md](MULTI-DELIVERY-M2.md).

1. Q1 follow-up: privacy review of a coarse drop-off area — or no batching suggestions at all with public data.
2. Planning buffer (recommend 10 min) and whether to show any time estimate to couriers.
3. Capacity rollout: transitional → strict, and how to force client updates.
4. Fix the existing tracking leak (independently of Multi-Delivery?) — it affects multiple active orders today.
5. Calibrate the app's 1.3 road factor (affects `km` and `fairPrice`) — separate change, separate approval.
