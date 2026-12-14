# Nearby orders with Geohash (feature branch `feature/geohash-feed`)

Status: **implemented on a feature branch, not merged, not deployed.** It was tested with unit tests, Security Rules tests on the local Firestore emulator, a local benchmark on synthetic data, a headless-browser smoke test with a mock API, and a **manual test by a team member through the real UI against the local emulators** (§4.1). It has **not** been run against production data or a production index.

## 1. What changes for users
- **Couriers see open orders within 15 km by default.** Before this change, the app read the first 100 open orders and filtered them in the browser.
- **Couriers can change the radius.** The chips offer 5, 15 and 50 km, plus "All" for every open order. The choice is saved on the device (`localStorage` key `dakka-radius`).
- **Nearby mode needs the courier's location.** Without a location, the feed falls back to "All", as before.
- A note under the chips says how far orders are shown, and that orders without a location appear only under "All".
- A second note appears if a range hit the per-query limit, meaning some nearby orders may be missing. It suggests a smaller radius.
- Senders see no change. New orders additionally store a `geohash` field.

## 2. Algorithm
1. **Encoding.** A geohash interleaves longitude and latitude bits (longitude first) and writes them in base-32. Nearby points usually share a prefix, so a single **string range** (`startAt` / `endAt` on an ordered field) selects a rectangular cell.
2. **What is stored.** `orders/{id}.geohash` holds 7 characters, computed from the **public, rounded location** (`fromGeo`, rounded to 0.01°). `orderGeohash()` re-rounds its input itself, so even a precise location passed by mistake produces the same hash as the public `fromGeo`. The hash therefore reveals nothing beyond what the public document already contains.
3. **Query planning** (`queryBounds`, the same approach as geofire-common):
   - Pick the largest number of bits whose cell is at least as big as the radius, in both latitude and longitude, at the circle's northern and southern edges. Latitude uses the smallest km-per-degree value, which is conservative.
   - Hash the centre and the 8 points of the bounding box (N, S, E, W and the 4 corners), clamping latitude and wrapping longitude across ±180°.
   - Turn each hash into a `[start, end]` string range. When the bit count is not a multiple of 5, the range covers the matching character interval.
   - Remove duplicate ranges and ranges contained in another. The result is at most 9 ranges, typically 4 to 6.
4. **Querying** (`db.listenNear`): one `onSnapshot` listener per range:

   ```
   where privacyVersion == 2, where status == 'open', orderBy geohash, startAt(start), endAt(end), limit(100)
   ```

   The results are merged by document id (`mergeById`), so duplicates are impossible.
5. **Exact filter.** Cells are rectangles, so they return some orders just outside the circle. The UI already filters by exact haversine distance on `fromGeo` and sorts nearest first. Orders with a missing or invalid `fromGeo` are dropped in nearby mode.
6. **Avoiding re-reads.** The UI queries **radius + slack**, where slack = 20% of the radius, at least 1 km and at most 10 km. For 15 km, it queries 18 km. It subscribes again only when the radius changes, or when `distance(queryCentre, currentPosition) + radius > queryRadius` (`stillCovered`, the triangle inequality). Normal GPS jitter and short moves therefore cause no new reads.

## 3. Architecture
| File | Change |
|---|---|
| `public/geo.js` (new) | Pure functions with no Firebase and no DOM: `encode`, `decodeBounds`, `queryBounds`, `distanceKm`, `validCoord`, `normalizeRadius`, `mergeById`, `filterNearby`, `orderGeohash`, `slackKm`, `stillCovered`. Shared by the browser and the Node tests. |
| `public/db.js` | `add()` writes `geohash`. New `listenNear(center, radiusKm, onData, onErr)`. `listen()` now also passes a stats object as a second argument, which older callers ignore. |
| `public/index.html` | `refreshOpenFeed()` chooses nearby or all, and decides when to re-subscribe. Adds the default radius, the radius chips (5, 15, 50, All), the notes, and the new translation keys `nearNote` and `nearMore` (Hebrew, Arabic, English). New-order alerts are suppressed for orders that appear only because the area changed. |
| `firestore.rules` | Accepts an optional `geohash`. It must be null or match `^[0-9b-hjkmnp-z]{1,12}$`, and a hash without `fromGeo` is rejected. No update path allows changing it. Nothing else changed. |
| `firestore.indexes.json` (new) and `firebase.json` | Composite index `orders(privacyVersion ASC, status ASC, geohash ASC)`. |
| `package.json` | `npm test` also runs the geo unit tests. New scripts `test:rules` and `bench:geohash`. The `deploy` script now includes `firestore:indexes`. |

### Backward compatibility
- **Older clients:**
  - Older clients that create orders without `geohash` are still accepted by the rules (tested).
  - Older clients only call `listen()`, which is unchanged.
- **Older orders without `geohash`:**
  - They cannot match a range query, so they appear only under "All". The UI note says so.
  - Open orders are short-lived, so this gap should close as old cached clients update. Backfilling open legacy orders would need an admin script run by the owner. This is not done here and would touch production data.
- **Index missing or not yet built:** the range query fails with `failed-precondition`. `listenNear` then falls back to "All" automatically, and the UI stops trying nearby mode for the session.
- **Mock API:** `window.__mockApi` without `listenNear` uses "All".

### Spark compatibility and security
- Only client SDK queries, Security Rules and a composite index are used. There are no Cloud Functions, and composite indexes are available on Spark.
- Read access is unchanged. Only a verified, non-blocked courier can read open `privacyVersion == 2` orders, and the nearby query is just a narrower form of the existing allowed query (tested: courier allowed; sender and unverified user denied).
- **What a wrong hash can do:** a sender could store a wrong but well-formed hash. That can only hide their **own** order from nearby queries; it cannot place it closer, because distance is computed from `fromGeo`. Rules cannot recompute a geohash.

### Invalid input and boundaries
- These are rejected as coordinates: non-finite values, values out of range, strings, and `(0, 0)` (a typical failed-geocode default).
  - An invalid centre or a radius of 0 means "All".
  - A radius is clamped to 200 km.
- Coverage is tested on these boundaries:
  - cell edges (the equator and the prime meridian)
  - the ±180° meridian
  - near both poles

## 4. Actual test results (13–14/12/2026, this machine)
| Test | Command | Result |
|---|---|---|
| Syntax and JSON checks, plus geo unit tests | `npm test` | **Passed.** 14 unit tests, including about 170,000 random coverage checks: Israel, cell edges, antimeridian, poles, and 200 random centres worldwide. |
| Existing role and Spark delivery rules | `npm run test:rules` → `tests/roles.cjs` | **Passed** (unchanged behaviour). |
| Geohash rules | `npm run test:rules` → `tests/geohash-rules.cjs` | **14 checks passed.** Valid, legacy and no-location creates are accepted. 5 invalid hashes are rejected, the courier cannot publish, the hash is immutable, the courier can read and the sender and unverified user are denied, and the public document carries no address. |
| UI smoke test | Headless Edge, mock API and fake geolocation, run locally and outside the repo | **Passed.** Starts in "All", switches to nearby at 18 km (15 + slack) after location, makes **no new query on a 0.7 km move**, re-subscribes on a 6.7 km move, re-subscribes at 60 km and saves the choice for 50 km, returns to "All", and shows no JS errors. |

The emulator tests accept an optional `DAKKA_TEST_PROJECT` environment variable (default `demo-dakka`). Setting it, for example to `demo-dakka-tests`, lets the tests run inside an emulator that is already running, without wiping the data used for manual testing.

### 4.1 Manual UI test (performed by Sofian, 14/12/2026)
**Setup:**
- The real app at `http://127.0.0.1:5000`, with the Auth, Firestore and Hosting emulators (`demo-dakka`), the real `firestore.rules` and **synthetic data only**.
- Accounts: 2 senders and 2 couriers, all with verified emails.
- The courier's location was set in browser DevTools > Sensors to 32.08, 34.78 (Tel Aviv).
- 10 open orders at about 1.5, 2.2, 3.0 (legacy, no `geohash`), 4.4, 9.3, 14.3, 22.4, 40.0 and 84.7 km, plus one with no location.

| Radius | Expected | Reported result |
|---|---|---|
| 5 km | 3 orders | **3 orders** ✔ |
| 15 km (default) | 5 orders | **5 orders** ✔ |
| 50 km | 7 orders | **7 orders** ✔ |
| All | 10 orders (including the legacy and no-location orders) | **10 orders** ✔ |

**Automated check of the same data:** the same scenario was also run as `courier1` through the Auth emulator and the real rules (5 km: T01, T10, T02; 15 km: + T03, T04; 50 km: + T05, T06; All: 10). It matched the manual result.

### Benchmark: before and after (`npm run bench:geohash`)
**Setup:**
- Local emulator with **synthetic** data only.
- 85% of the orders cluster around 4 cities and the rest are spread across the country.
- About 10% are legacy orders without `geohash`, and about 5% have no location.
- The limit is 100 per query, as in `db.js`.
- "Before" is the current `main` query: the first 100 open orders, then a browser-side distance filter.

**Measured vs. estimated:**
- *Docs measured* is `snapshot.size` returned by the emulator.
- *Est. reads* applies Firestore's documented billing rule: 1 read per returned document, minimum 1 per query. The emulator does not bill, so this is an estimate.
- For listeners this covers only the initial snapshot. Later changes bill only changed documents, but re-subscribing, or reconnecting after more than 30 minutes offline, reads everything again.

**300 open orders** (a realistic upper range for this app), courier at the city centre:

| Centre | Radius | True nearby (all / with hash) | Before: docs / est. reads | Before: shown (recall) | After: queries | After: docs / est. reads | After: shown | After: recall (hash / all) |
|---|---|---|---|---|---|---|---|---|
| Tel Aviv | 5 km | 45 / 38 | 100 / 100 | 16 (36%) | 4 | 98 / 98 | 38 | 100% / 84% |
| Tel Aviv | **15 km** | 129 / 111 | 100 / 100 | 40 (31%) | 4 | 123 / 123 | 111 | **100%** / 86% |
| Tel Aviv | 50 km | 150 / 132 | 100 / 100 | 48 (32%) | 6 | 210 / 210 | 107 | 81% / 71% |
| Jerusalem | **15 km** | 49 / 44 | 100 / 100 | 19 (39%) | 4 | 53 / 53 | 44 | **100%** / 90% |
| Haifa | **15 km** | 32 / 28 | 100 / 100 | 10 (31%) | 6 | 32 / 35 | 28 | **100%** / 88% |
| Be'er Sheva | 5 km | 10 / 10 | 100 / 100 | 4 (40%) | 6 | 22 / 23 | 10 | 100% / 100% |
| Be'er Sheva | **15 km** | 24 / 22 | 100 / 100 | 10 (42%) | 4 | 25 / 25 | 22 | **100%** / 92% |

**1,000 and 3,000 open orders** (stress test):
- **With the limit of 100 per range,** dense areas truncate. At 15 km, recall over orders that have a hash was 67–100% at 1,000 orders and 25–87% at 3,000. With 3,000 orders the "before" query showed only 2–4% of nearby orders.
- **Without the limit,** the same ranges reached **100% recall of hashed orders in all 36 scenarios** across the three sizes. The algorithm itself misses nothing; missing results come only from the limit policy.
- **Share of returned documents inside the circle:**
  - about **83–90% at 15 km**
  - 31–45% at 5 km
  - 13–56% at 50 km, where cells are coarse

**Emulator timings** (this machine, not production latency): on average 17–25 ms for the single "before" query, and 77–97 ms for the 4–6 "after" queries run one after another. The app runs them in parallel as listeners.

**Interpretation:**
- **Default 15 km, realistic load:**
  - Recall rises from about 31–42% to **100%** of hashed orders.
  - Reads stay similar to before: 25–123 compared with a fixed 100, so cost is about equal or lower.
  - Legacy and no-location orders are visible only under "All".
- **50 km:** reads more documents (up to 210 at 300 orders) because cells are coarse. It is an explicit choice by the courier.
- **Very high load (1,000+ open orders):** the limit of 100 per range truncates in dense cities, and the UI shows the truncation note. A follow-up could raise the limit, or narrow the ranges when a range is full.

## 5. Limitations
- **Legacy orders:** orders without `geohash` are not in nearby results until they are taken or cancelled. Use "All" to see them.
- **Truncation order:** truncation inside a range follows geohash order, not distance.
- **Distance measure:** distance is straight-line (haversine) between the courier and the **rounded** pickup location, so it can be off by about 0.8 km. It is not road distance.
- **Moving couriers:** a courier who moves far re-subscribes, which costs a full re-read of the new area.
- **Production index:** not created or tested. The emulator does not enforce composite indexes, so the index has only been validated as configuration.
- **Hash integrity:** the hash is not verified by the server (see §3).

## 6. Rollout and rollback (requires the owner's approval)
**Rollout:**
1. Deploy `firestore:indexes` and wait until the index is built.
2. Deploy `firestore:rules`, which accepts the new optional field.
3. Deploy hosting.

**Order matters.** New clients writing `geohash` against the old rules would be rejected, because of `hasOnly`.

**Rollback:**
- Revert hosting to the previous version. Older clients ignore the field.
- The rules change and the index can stay in place, since both are additive.

Never deploy Functions on Spark (see `SPARK.md`).
