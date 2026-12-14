# Multi-Delivery: M3 (route for accepted orders, option B)

Branch: `feature/multi-delivery` (local, not pushed). It builds on M2 and the security fix ([MULTI-DELIVERY-M2.md](MULTI-DELIVERY-M2.md), [LOCATION-PRIVACY.md](LOCATION-PRIVACY.md)).

**Scope:**
- Route ordering for orders the courier has **already accepted**: nothing about open orders.
- Spark only: no Cloud Functions, no paid or external routing API, no new external service.
- All data used is synthetic. All runs used local emulators only. Nothing was pushed, merged, deployed or switched on.

## 1. What the courier sees

With **two or more** active orders (taken or picked), the "Active jobs" screen shows a route card above the job cards. With one order the screen is exactly as before: no card, same buttons, same flow.

**Each stop shows:**
- its number;
- "Pickup" or "Drop-off" and the restaurant name;
- the private address;
- the estimated straight-line distance from the previous stop and the estimated arrival time;
- Waze and Map buttons for that stop.

**Labels:**
- The card is labelled "Suggested order (calculated)" or "Your order".
- A total line: "≈ X km straight-line · est. finish HH:MM".
- An estimate note naming the assumptions: 25 km/h, road factor 1.45, 4 min per stop. It says that actual distance and time may differ.

**Manual reordering:**
- ▲/▼ buttons with a 40 × 36 px touch area and labelled for screen readers.
- A move is offered only if the result still respects the rules; otherwise the button is disabled.
- "Use suggested order" resets.

**Direct-delivery-only orders:**
- Shown with a "Direct delivery" badge.
- Driven pickup → drop-off with nothing in between.
- Once picked up, the drop-off is the first stop. Moves that would break this are disabled.

**Courier start position (M4 stabilization).** The first leg is measured from the courier's position only if `usableStart()` (`route-view.js`) accepts it:
- the coordinates are valid;
- the fix is recent: at most 10 minutes old, judged by its timestamp, and not in the future;
- its reported accuracy is at most 2 km.

Otherwise the card shows no first leg and says why ("unknown", or "old or imprecise"). There is **no distance limit**: a precise, recent position far away is shown as it is. The card re-checks the start on each new position and once a minute.

Root cause of the 4029 km first leg in the manual demo: before the emulator location was set, the browser reported a position far from the synthetic orders. The calculation was correct for that input, but the code did not check accuracy or age.

**Stops without exact coordinates** (no geocoded private location) are listed under "No map location – not included in the estimate". They are still navigable by address.
- An order with an unknown pickup is kept out of the plan entirely.
- An order with an unknown drop-off is planned up to the pickup.

Languages: he, ar and en, with RTL/LTR and `<bdi>`/`dir="auto"` for mixed text. Tested at 390 px with no horizontal overflow.

## 2. What it never does

- **No suggestions for open orders:** no savings, compatibility or "batch" claims. The app does not import `suggestBatches`, `capacityState`, `sequentialBaseline` or `insertionRoute`. A static test enforces this.
- **No bulk acceptance:** one accept button per open order, one order per tap, no batch-accept API in the client. A static test enforces this.
- **No automatic acceptance.** The end-to-end test checks that open orders stay open.
- **No public data:** no destination geohash or coordinates published.
  - Exact coordinates are read only from the order's private contact document, which only the order's parties can read.
  - The rounded public coordinates are never used for the route.
  - The saved manual order in `localStorage` holds stop keys only (`orderId:P/D`), never addresses or coordinates. Tested.
- **No new network calls:** the route is computed on the device (`public/route-view.js`, a pure module). Navigation buttons open Waze or Google Maps only when tapped, exactly like the existing job-card buttons.

## 3. Location sharing: only with a verified single-order list

Before M3, the client shared when its own view showed one active order. It now requires a **verified** list:

- **`syncLoad()`** runs when the set of active orders changes. It:
  - queries the server's active orders;
  - compares them with `loads/{uid}`;
  - repairs the list where the rules allow: removes finished orders, creates a missing list (legacy assignment), adds missing active orders;
  - reads it back.
- It returns the list only if the list matches the active orders exactly; otherwise `null`.
- `null` means **unsafe**: no private live position and no public position. Verification is retried after 60 s.
- The rules enforce the same rule independently (LOCATION-PRIVACY.md).

| Situation (tested end to end) | Result |
|---|---|
| Legacy assignment, no list | List created and verified; sharing for the single order |
| List missing an accepted order | Repaired; with two orders no sharing |
| List with an entry the client cannot repair (written by an admin or a bug) | Left as is; **no sharing** for 22 s of movement. Sharing resumed only after the list was fixed (control run) |
| Back to one order after cancellation or delivery | List pruned; sharing resumes |

## 4. Tracking revocation race (previously untested)

To time the race deterministically, `db.js` has a **test-only pause point** after the acceptance pre-read. It is active only when the page runs on `localhost`/`127.0.0.1`: the same condition that connects to the emulators. It cannot run on a real host.

| Change between the pre-read and the transaction | Result |
|---|---|
| Owner revokes the first order's link | Acceptance succeeds (retry without clearing); list has both orders; old link unreadable |
| Owner rotates the link (new token, no position) | Acceptance succeeds; new link has no position |
| Courier's position on the first order refreshed | Acceptance succeeds and clears the position in the same transaction |

## 5. Tests (local emulators, synthetic data)

| Suite | Result |
|---|---|
| `tests/route-view.test.mjs` (new): accepted-only input, private coordinates only, missing coordinates, equality with brute force on 300 random instances, direct delivery, manual moves, reconciliation, legacy over-cap (5 orders exact, 7 greedy), estimate formula, navigation targets | 9/9 |
| `tests/m3-static.test.mjs` (new): no suggestion or bulk-accept code, pure route module, labelled estimates, verified-list gate, test hook local-only | 5/5 |
| `npm test` total (geo 14, feed-rank 14, tracking 8, i18n 102 strings incl. 17 route strings, order-parse 20, route-plan 13, loads-plan 9, route-view 9, m3-static 5) | Passed (56 node tests) |
| Rules: roles, geohash 14, tracking 56, privacy 41, multi-delivery 64 | Passed (unchanged by M3) |
| End to end through the real `index.html` + `db.js` in headless Edge, 390 px (scratch script, not in the repo) | **47/47, two consecutive runs** |

**The end-to-end run covered:**
- a single order (unchanged), a legacy assignment, no automatic acceptance;
- simultaneous orders: route, rules, labels, navigation, manual move, reload, reset;
- missing coordinates, cancellation, pickup, delivery confirmation;
- verified and unverified lists;
- direct delivery;
- he/ar/en direction, translation and overflow;
- the revocation race (3 variants);
- no uncaught page errors.

## 6. Blockers before any production release

None of these were done, by instruction. Each needs a decision or approval.

**Deployment and migration**
1. **Deploy `firestore.rules` and `firestore.indexes.json`.** Not done. The new composite index `orders(courier, status)` serves the courier's active-order query. The emulator does not enforce indexes, so the query must be checked on a real (test) project.
2. **Client update coverage.** The app is a PWA with no minimum-version check. Old cached clients keep the legacy acceptance path until the switch, and their users cannot accept orders after it. Needed: a version gate or a defined update window, plus a release note for couriers.
3. **Run the migration** (`tools/migrate-loads.mjs`). It needs a service account and `npm ci --prefix functions` on a trusted machine, with `--confirm-project`. Never run against a real project.
4. **Flagged couriers:** over-cap, solo held with another order, or a list longer than 5. They need manual handling. The switch refuses while a too-long list exists (exit 3); over-cap gives exit 4 and `capacityEnforced: false`.
5. **Switch (M4 revision):** a single `--strict on` runs pre-pass → switch → final pass with verification (M2 §4). Until it reports `capacityEnforced: true`, **capacity is not enforced** for old clients. The remaining detected-only window is F10 in `docs/M4-SECURITY-REPORT.md`.

**Verification on a real project**

6. **Billable reads are estimated, not measured.**
   - Rule `get()` calls on position writes: about +2 per write.
   - `syncLoad()`: one query plus two reads per change of the active set.
   - Measure on a test project against the Spark quota of 50k reads/day.
7. **Real devices.** Geolocation and `watchPosition` on iOS Safari and Android Chrome (PWA, background limits). Only headless Edge with emulated geolocation was tested.

**Product and security decisions**

8. **Estimates are assumptions:**
   - 25 km/h, road factor 1.45, 4 min per stop;
   - the 45-minute planning window minus the 10-minute margin (`bufferMin`), an experimental assumption from M2;
   - synthetic benchmark only.
   The UI labels them, but the team should decide whether to show times at all before real-world calibration.
9. **Road coefficient 1.3** for the public `km` and `fairPrice` is unchanged. The measured discrepancy (M2 §6) awaits a separate decision.
10. **Security review of the merged rules by a second person.** All tests were written by the same author as the rules.
11. **Integration order:** this branch contains #34–#37 (open PRs) and the security fix. Their merge order (docs/INTEGRATION-ORDER.md) must be decided first, and the security fix should be reviewed as its own PR.
12. **Residual risks** in LOCATION-PRIVACY.md §6: R1 was closed in M4 (`liveAllowed = onlyActive`); the others still apply until the switch. M4 findings F10 and F11 are open (`docs/M4-SECURITY-REPORT.md`).

The consolidated list of M4 release blockers is in `docs/M4-FINAL-REPORT.md` §5.

## 7. Files

| File | Change |
|---|---|
| `public/route-view.js` | New, pure |
| `public/index.html` | Route card, 17 strings × 3 languages, CSS, verified-list gate in `syncLive` |
| `public/db.js` | `syncLoad()` verification and repair; local-only test pause point |
| `firestore.indexes.json` | New composite index `orders(courier, status)` |
| `tests/route-view.test.mjs`, `tests/m3-static.test.mjs` | New |
| `tests/i18n.test.cjs`, `tests/check-syntax.cjs`, `package.json` | Updated test lists |
