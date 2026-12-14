# Multi-Delivery: M2 (security rules and emulator tests)

Branch: `feature/multi-delivery` (local, not pushed). It includes the integration branch (main + #34–#37), M0/M1, and the security fix `security/tracking-single-order`, merged locally.

**Scope:** rules, a migration tool, and tests only. There is **no UI** (M3 has not started). Everything stays Spark-compatible: no Cloud Functions, no paid services, no external APIs. All data used is synthetic, and all runs used local emulators only.

## 1. How each decision was implemented

| # | Decision | Implementation |
|---|---|---|
| 1 | No destination geohashes or exact coordinates in public | Nothing new is published. The public order still has `toGeo: null` and no drop-off area. Alternatives are evaluated in §2. |
| 2 | 10-minute planning margin | `DEFAULTS.bufferMin = 10` in `public/route-plan.js`, with a unit test. The benchmark keeps its own buffer settings, so M0 results reproduce exactly (§7). |
| 3 | Capacity ≤ 3, secure migration, no claim while bypassable | Rules plus the `loads` list, a migration tool and a rollout switch (§3–§5). **Capacity is enforced only after the switch is on and the migration has run.** Before that, old clients can bypass it, and this document does not claim otherwise. |
| 4 | Live Tracking privacy | Separate branch `security/tracking-single-order`: see [LOCATION-PRIVACY.md](LOCATION-PRIVACY.md). Positions only while the order is the courier's only active order. Enforced by rules; no next-stop state is trusted. |
| 5 | Road coefficient 1.3 unchanged | Unchanged. The discrepancy is documented in §6. |

## 2. Destination privacy: alternatives

Public data per open order: pickup rounded to 0.01°, and `km` (straight-line distance × 1.3, rounded). There is no drop-off.

| Option | What is revealed, to whom | Spark | M0 evidence | Status |
|---|---|---|---|---|
| A. Public drop-off geohash-5 | Drop-off area (~5 km) to every courier | Yes | area/exact: mean saving 35.4% | **Not approved** (decision 1) |
| B. **Plan only accepted orders** | Nothing new: a courier already sees the exact addresses of its own accepted orders (`private/contact`) | Yes | Not measured separately. M0 measured choosing and ordering together. | **Recommended for M3** |
| C. Suggestions from public data only | Nothing new | Yes | none/exact: mean 7.9%; 89 of 283 suggestions were worse than delivering separately | Not recommended: misleading savings claims |
| D. Server-side matching (hidden destinations) | Nothing to couriers | **No**: needs Cloud Functions, Blaze | — | Excluded |
| E. Coarse direction (sector + distance band) | Less than A, still a public destination hint | Yes | Not measured | Would need a separate privacy review and approval |
| F. Courier requests details, sender approves | Exact drop-off to one courier, with consent | Yes | Not measured | Possible later; needs UI and rules |

**Recommendation for M3 (not implemented):**
- Use B. Order the stops of orders the courier has **already accepted**, using their private exact addresses.
- Show no savings claim for open orders.
- At most, mark an open order as "pickup near your route" from public data, without a number.

## 3. Rules added in M2

On top of the security fix (`loads/{uid}`, `config/rollout`):

- **Capacity:** a list holds at most 3 entries. After the switch, every acceptance must be in the list, and the list cannot drop an active order. So a courier cannot hold more than 3 active orders through the rules.
  - A longer list written by the migration (an over-cap courier from the legacy era) may only shrink.
- **Batch acceptance:** several orders plus the list in one transaction. It is atomic: if any order is no longer open, nothing is written.
- **Direct delivery only (`solo`):**
  - An optional boolean on order creation; immutable afterwards, because no update rule lists the field.
  - Any list that gains an entry and has more than one entry may not contain a `solo` order. So a solo order is never accepted together with another order, and nothing is added while one is held.
  - A solo order can be accepted only through the list. The legacy path is denied **even before the switch**.

**Rule access limits** (official: 10 per document operation, 20 per transaction):
- A batch of 3 touches about 7–9 distinct documents. Tested.
- The migration's over-cap lists are checked on their first 5 entries. Longer lists block the switch (§4).

## 4. Migration and rollout (tools)

| File | Role |
|---|---|
| `tools/loads-migration.mjs` | SDK-independent core. `planLoads` (pure), `migrateLoads` (idempotent batches; a courier's list and its position clearing always share a batch) and `setStrict`. |
| `tools/migrate-loads.mjs` | Admin SDK CLI. Dry run by default; `--apply`; `--strict on\|off`. It refuses anything but the emulator unless `--project X --confirm-project X` is given. Output is counts and shortened courier ids only. It runs on Spark from a trusted machine and needs `npm ci --prefix functions`. |

**Rollout:**
1. Deploy the rules (switch off).
2. Release the client that writes lists.
3. `migrate-loads --apply`.
4. `--strict on`. This is **refused** unless a fresh dry run is clean: no pending list, no stale public position, and no list longer than 5.
5. `--apply` again, to reconcile acceptances made by old clients between steps 3 and 4. After the switch none can happen.

**Rollback:** `--strict off`. Public positions stop again. Deliveries continue.

**Failure handling (tested):**
- An interrupted run leaves some lists written; the rest are reported pending and a re-run completes them. A third run writes nothing.
- A missing config document counts as "switch off".
- An over-cap courier gets their true list (not truncated) and is flagged. They cannot add orders, and can shrink only as orders finish.
- A courier holding a solo order plus another (legacy) is flagged.
- A list longer than the rules can check blocks the switch, for manual handling.

## 5. What is and is not enforced

| Phase | Capacity ≤ 3 | Solo never batched | Location only with one order |
|---|---|---|---|
| Rules deployed, switch off | **Not enforced** for couriers without a list (old clients); enforced for list holders | Enforced, except that a courier with legacy acceptances could create an incomplete first list | No public position at all. Private live position: list holders single-only; couriers without a list keep the old behaviour |
| Switch on, after migration | **Enforced** | Enforced | Enforced (public and private) |

## 6. Road distance coefficient (unchanged, documented)

- The app uses `km = max(1, round(straight × 1.3))` for the public `km` and `fairPrice`.
- Local OSRM measurements (M0, synthetic on-road points):

| Measurement | Road/straight factor |
|---|---|
| Random pairs, dense area | median 1.44 |
| Random pairs, medium | median 1.68 |
| Random pairs, rural | median 1.74 |
| Route legs | median 1.81 (p10 1.31, p90 3.37) |

- So 1.3 underestimates road distance. That affects displayed `km` and price suggestions, not the security rules.
- Per decision 5 it stays 1.3. Changing it would alter prices and needs a separate decision, since OSRM is free-flow car routing and the data is synthetic.
- The planner keeps its own time-estimate factor (`roadFactor` 1.45), which is separate from the public `km`.

## 7. Tests (local emulator, synthetic data)

| Suite | Result |
|---|---|
| `tests/multi-delivery-rules.cjs` (new) | 64/64 checks passed |
| `tests/loads-plan.test.mjs` (new): plan, idempotence, interrupted run, batch grouping, switch preconditions, 10-minute default | 9/9 passed |
| Admin CLI against the emulator (scratch script; `firebase-admin` 12.7.0 installed outside the repo) | 9/9 passed |
| Mutation check: the solo rule removed | Suite fails at the first solo denial (expected) |
| `tracking-privacy-rules.cjs` 41/41, `tracking-rules.cjs` 56/56, `geohash-rules.cjs` 14/14, `roles.cjs` | Passed on the merged rules |
| `npm test` (geo 14, feed-rank 14, tracking 8, i18n, order-parse 20 + route-plan 13 + loads-plan 9) | Passed |
| `npm run bench:md` after the change | Identical to M0 except the timing column |

`tests/multi-delivery-rules.cjs` covers:
- **solo:** create, type, immutability, legacy, alone, with others;
- **batches:** of 3, of 4 (atomic denial), over capacity;
- **list manipulation:** replacing the list to make room, ignoring existing assignments;
- **forged lists:** open order, non-string, non-list, extra field, foreign list, delete, emptying;
- **concurrency:** overlapping batches by two couriers, one courier on two devices;
- **existing assignments:** before the switch;
- **migration:** dry run, flags, refused switch, interrupted run, an acceptance during the migration window, re-run, idempotence, stale position cleared;
- **after the switch:** legacy refused, over-cap cannot add or drop and shrinks after a delivery, positions only with one order;
- **missing config, rollback, too-long list.**

**Run:**
```
npm run test:tracking-rules     # roles + tracking + privacy + multi-delivery rules
```

## 8. Firestore reads: measured and estimated

- **Measured in code paths (client document reads):** acceptance reads the list, each active order, and up to 2 tracking documents (only on 1 → several); inside the transaction, each order once more. A first list adds one query.
- **Migration (measured by construction):** one query over active orders, one over lists, and up to 2 reads per order of couriers with several orders.
- **Estimated, not measured:** rule `get()`/`exists()` calls on position writes (about +2 per write) may be billed. The emulator does not report billing. Confirm on a test project before release.

## 9. Not done / open

- No UI: batch offers, the "direct delivery only" checkbox for senders, and the capacity message beyond `'full'`.
- No client API for batch acceptance. The rules support it and the tests use the same transaction shape.
- No run against a real project. That needs a service account and the user's approval.
- ~~The race "link revoked between the client's pre-read and its transaction" is not directly tested.~~ Tested in M3 ([MULTI-DELIVERY-M3.md](MULTI-DELIVERY-M3.md) §4).
- Option B's benefit (ordering only already-accepted orders) is not yet measured separately.
- Limits from M0 still apply: one author, synthetic data, assumed traffic.
