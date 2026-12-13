# Smart Feed: explainable ranking of available orders (branch `feature/smart-feed`)

Status: **implemented on a local feature branch, not pushed, not deployed.** The branch is built on `feature/geohash-feed` (PR #34). It was tested with unit tests, a translation check, a benchmark and simulation on synthetic data, and a headless-browser UI test (with a mock API) in Hebrew, Arabic and English at a phone width of 390 px. A local demonstration on the Firebase emulators is prepared. It has **not** been tested by real couriers.

## 1. What changes for couriers
A second chip row on the "available deliveries" screen chooses the order of the list:

| Mode | Order | Notes |
|---|---|---|
| **📍 Nearest** (default) | Pickup distance, closest first. Without a location: newest first | Same as the previous behaviour |
| **✨ Smart** | Smart score, highest first | Explanation badges on each card, plus a line showing the weights |
| **₪ Price** | Price, highest first; ties broken by distance | |

- **Nearest stays the default until Smart is validated with real usage.** The choice is saved on the device (`localStorage` key `dakka-feed-mode`).
- **The existing filters still apply.** If the courier picks a sort in the existing "Sort by" menu, that sort overrides the mode.
- **Radius first:** the radius filter from the Geohash feature is applied before ranking.

## 2. Algorithm
Ranking runs only in the browser (`public/feed-rank.js`). It uses fields that are already on the public order document (`price`, `km`, `fromGeo`, `createdAt`, `day`, `time`) and the courier's position.

| Factor | Weight | Value in 0..1 |
|---|---|---|
| Revenue per km | **40%** | `price ÷ (pickup km + trip km)`, mapped linearly from 1.5 ₪/km (0) to 6 ₪/km (1) |
| Pickup proximity | **30%** | `1 − pickup km ÷ radius` (default 15 km) |
| Waiting time | **15%** | Minutes since the order was posted ÷ 60, capped at 1 |
| Urgency | **15%** | `1 − minutes until the ready time ÷ 180`. An order that is ready now or overdue gets 1 |

The score is the weighted sum, shown as 0–100.

**Calibration.** The ₪/km limits match the price the app itself suggests (`fairPrice`), which works out to about 3–4 ₪ per km of pickup plus trip. An order at the suggested price therefore scores about 0.3–0.55 on revenue.

The first limits (2–12 ₪/km) were too high: real values hardly ever reach them, so the revenue factor almost never moved. The benchmark exposed this, and the limits were corrected.

**Invalid and missing data.** Missing data never raises an order's score; this is tested as a property.

| Data problem | Treatment |
|---|---|
| Price missing, ≤ 0 or not a number | Revenue = 0 |
| Trip length missing or invalid | Assumed to be 10 km (conservative) |
| Pickup location missing or invalid | Proximity = 0, and the pickup is counted as being at the radius edge for revenue |
| Creation time missing or in the future | Waiting = 0 |
| Ready date or time invalid (including dates such as 31/02) | Urgency = 0 |
| Courier position unknown | Proximity is removed **for every order** and the other weights are scaled up, so the comparison stays fair |

**Ordering and ties.**
- Ranking is deterministic and does not change its input.
- Duplicate ids and `null` entries are dropped.
- **Ties:**
  - Smart: nearest first, then oldest (fairness), then id.
  - Price: nearest first, then newest.
  - Nearest: newest first.

**Explanation badges** (Smart mode only). Each card shows at most 2 badges, ranked by their contribution to the score:

| Badge | Shown when |
|---|---|
| "₪X/km" | The revenue factor is at least 0.5 |
| "Near pickup" | The pickup is within 3 km |
| "Urgent" | The order is ready within 30 minutes, or overdue |
| "Waiting N min" | The order has waited at least 15 minutes |

The score appears as a tooltip on the badges.

## 3. Architecture and constraints
| File | Change |
|---|---|
| `public/feed-rank.js` (new) | Pure functions with no Firebase and no DOM: `features`, `parts`, `scoreOrder`, `badges`, `rankOrders`, `readyAt` |
| `public/index.html` | The mode chips (`#feedMode`) and the ranking in `render()`. Badges on available-order cards. New strings in Hebrew, Arabic and English. 3 CSS rules that reuse the existing Dakka tokens (`--soft`, `--ink`, `--brand`) |
| `tests/feed-rank.test.mjs`, `tests/i18n.test.cjs`, `tests/feed-bench.mjs` (new) | Unit and property tests, a translation check, and the benchmark and simulation |
| `package.json`, `tests/check-syntax.cjs` | `npm test` also runs the new tests. New `bench:feed` script |

**Constraints:**
- **No additional Firestore reads.** Switching mode only re-ranks data that is already loaded. The UI test confirmed that switching through all three modes started no new listeners.
- **No paid AI services**, no Cloud Functions and no change to the rules. This keeps the feature compatible with the Spark plan.
- **Privacy:** only public order fields are read (verified by a test that records every property the ranking touches). No courier behaviour is stored. The only thing saved is the chosen mode, on the device.
- **Rollback:** switching to Nearest restores the previous behaviour exactly. Reverting the branch removes the feature without any data migration.

## 4. Actual test results (14/12/2026, this machine)
| Test | Result |
|---|---|
| `npm test`: syntax and JSON, 14 geo tests, **14 Smart Feed tests**, **i18n check of 51 strings** | Passed |
| i18n: the Geohash strings (`nearMe`, `all`, `km`, `nearNote`, `nearMore`, `locOk`, `locNo`) and the Smart Feed strings exist and are non-empty in he/ar/en, their placeholders match, and the Hebrew and Arabic are really translated | Passed |
| `roles.cjs` and `geohash-rules.cjs` (emulator, isolated project) | Passed. Rules unchanged by this branch |
| Headless Edge UI test, mock API, in he, ar and en | Passed. Default is Nearest (A, B, C). Smart gives B, A, C with the badges "₪6.1/km" and "Urgent" on B. Price gives C, B, A. The mode is saved. Direction is RTL for he/ar and LTR for en. No JS errors and no extra reads |
| Phone width 390 px, he/ar/en screenshots | Passed. Chips wrap, the badges match the existing tag style, and nothing extends beyond the viewport (the width was also measured, in this branch and in `main`) |

### 4.1 Ranking cost (Node, this machine)
| Open orders | Median ms (nearest / smart / price) | p95 ms (worst mode) |
|---|---|---|
| 100 | 0.10 / 0.08 / 0.07 | 0.19 |
| 300 | 0.25 / 0.21 / 0.21 | 0.40 |
| 1000 | 0.95 / 0.78 / 0.82 | 1.88 |

The cost is negligible next to a single render of the page.

### 4.2 Dispatch simulation (synthetic model, not a prediction)
**Model:**
- 240 minutes of activity, with orders and couriers within about 15 km of Tel Aviv.
- **Prices:** the app's `fairPrice(trip)` multiplied by a random factor between 0.7 and 1.5.
- **Ready time:** 0–120 minutes after the order is posted.
- **Couriers:** each free courier **always takes the top order** of their feed.
- **Distances:** straight-line.
- Averages over 20 random seeds.

| Load | Mode | Avg courier ₪/km | Avg pickup km | Avg wait min | p95 wait | Max wait | Left open > 60 min at the end |
|---|---|---|---|---|---|---|---|
| Balanced | Nearest | 3.34 | 6.33 | 10.2 | 38.8 | 97.6 | 1.4 |
| Balanced | **Smart** | 3.33 | 6.51 | 10.8 | 38.0 | **79.5** | **0.6** |
| Balanced | Price | 2.82 | 9.15 | 8.8 | 39.0 | 119.8 | 2.7 |
| Busy | Nearest | 3.95 | 3.90 | 18.7 | 66.0 | 208.8 | 26.6 |
| Busy | **Smart** | **4.00** | 4.21 | 25.0 | 73.3 | **182.1** | **19.7** |
| Busy | Price | 2.93 | 9.10 | 10.2 | 48.1 | 221.1 | 33.8 |

(Balanced load: 0.5 orders and 0.55 couriers per minute. Busy load: 0.8 orders and 0.6 couriers per minute.)

**What the simulation shows:**
- **Earnings:** in this model Smart earns about the same per km as Nearest (−0.3% to +1.3%).
- **Fairness:** Smart cuts the longest wait (−19% balanced, −13% busy) and the number of orders left waiting over 60 minutes (−57% balanced, −26% busy).
- **The cost:** under busy load, the average wait rises from 18.7 to 25.0 minutes, because older orders are served first.
- **Price mode** is clearly worse for couriers: lower ₪/km and much longer pickups.

The results support keeping **Nearest as the default** for now and offering Smart as an option. They do not prove that Smart earns couriers more.

## 5. Local demonstration (synthetic data, emulators)
1. Run `firebase emulators:start --only auth,firestore,hosting --project demo-dakka` and open `http://127.0.0.1:5000`.
2. Seed the synthetic accounts and orders with the local seed scripts.
3. Log in as `courier1@dakka.test`. In DevTools > Sensors, set the location to 32.08, 34.78.
4. Open "available deliveries". The list should be ordered by Nearest.
5. Switch to Smart and Price, and check the badges and the order against the expected ranking printed by the seed check.

**The demo orders:**

| Order | What it is |
|---|---|
| S01 | Cheap and near |
| S02 | Well paid and urgent |
| S03 | Expensive and far |
| S04 | Waiting a long time |
| S05 | Ordinary |
| S06 | Invalid price, trip and date |

**Expected order at 15 km:**
- **Smart:** S02 first (score 86), and S06 (invalid data) near the end.
- **Price:** S03 first.
- **Nearest:** S01 first.

## 6. Limitations and next steps
- **The weights are an initial choice, not a learned model.** Validating them needs real usage data, such as which order couriers accept and how long orders wait.
- **The "Urgent" badge** also marks **overdue** orders. Orders that stay open for a long time keep showing as urgent and waiting.
- **Distances** are straight-line, from the rounded public location (about ±0.8 km).
- **Proximity** is scaled to the active radius. At 50 km, a 20 km pickup still gets a positive proximity value.
- The simulation assumes couriers always take the first order, which real couriers will not do.
- **Sender ratings are not used.** They would need extra reads.
