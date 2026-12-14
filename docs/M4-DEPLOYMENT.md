# M4 — Deployment checklist, rollback plan and PR merge order

Status: **plan only.** Nothing was pushed, merged, deployed or migrated. Every step needs the team's approval.
Everything stays on Firebase **Spark**: no Cloud Functions deploy, no Blaze, no paid APIs.
Do not start before the release blockers in `docs/M4-FINAL-REPORT.md` §5 are closed or explicitly accepted.

## 1. Recommended PR merge order

| Step | PR / branch | Why at this point | Re-run before merging |
|---|---|---|---|
| 1 | #34 `feature/geohash-feed` → `main` | Changes the order schema and rules first | `npm test`, `test:rules` (roles + geohash 14) |
| 2 | #35 `feature/smart-feed`, retargeted to `main` | Depends on #34; client-only ranking | `npm test` (feed-rank 14), feed UI check |
| 3 | #36 `feature/live-tracking` | Adds `tracks`/`trackKeys`; resolve the additive conflicts (docs/INTEGRATION-ORDER.md) | `test:tracking-rules`, tracking E2E |
| 4 | **New PR:** `security/tracking-single-order` | Closes the location leak of #36 (R1, two-device race). Must land **before** any further feature, and be reviewed on its own | `tracking-privacy-rules` 41, `location-gate` 4, `sec-ui` 21 |
| 5 | #37 `feature/order-assistant` | Client-only. Its release gate (explicit address confirmation) must be closed first or the feature kept off | `npm test` (order-parse), OA UI test **with publish** |
| 6 | **New PR:** `feature/multi-delivery` (M0–M4) | Needs everything above; contains the migration tools | everything in `docs/M4-FINAL-REPORT.md` §2 |

`dakka-security-center`, `integration/local-34-37` and the academic documents are not part of this order and stay untouched.

## 2. Deployment checklist (per environment: first a separate test project, then production)

**Before**
- [ ] Blockers in the final report §5 closed or accepted in writing by the team.
- [ ] Second-person review of `firestore.rules` (B8).
- [ ] `npm test` and all emulator suites green on the exact commit to deploy.
- [ ] Trusted machine prepared: `npm ci --prefix functions` (for `firebase-admin`), a service account for the **test** project only.
- [ ] Back up the rules and indexes currently deployed (Firebase console → Rules history; `firebase firestore:indexes > indexes-before.json`).

**Deploy (switch stays off)**
- [ ] `firebase deploy --only firestore:rules,firestore:indexes` (never `functions`: see `docs/SPARK.md`).
- [ ] Wait until the `orders(courier, status)` index is built. The emulator does not enforce indexes.
- [ ] `firebase deploy --only hosting` (the client that writes lists).
- [ ] Release note to couriers: "update/reload the app". The PWA has no minimum-version gate (B3).

**Measure (test project)**
- [ ] Billable reads per acceptance, per position write and per `syncLoad`, read from the usage page and compared with the estimates in the final report §4.
- [ ] Real devices: iOS Safari and Android Chrome, PWA, `watchPosition` (B7).

**Switch**
- [ ] `node tools/migrate-loads.mjs --project <id> --confirm-project <id>` (dry run). Review the flags.
- [ ] Handle `too-long` couriers manually (otherwise the switch is refused, exit 3).
- [ ] `node tools/migrate-loads.mjs --project <id> --confirm-project <id> --strict on`.
  - Exit 0 with `capacityEnforced: true`: done.
  - Exit 4: re-run the same command, then handle the `over-cap` and `solo-batched` flags manually. Do not announce capacity enforcement.
  - Exit 1: re-run (idempotent).
- [ ] Re-run a dry run: `writes: 0`, `clears: 0`.

**After**
- [ ] Watch daily reads against the Spark quota (50k/day). A quota overrun stops **all** Firestore access until the reset.
- [ ] Spot-check: a courier with 2 orders shares no position; with 1 order, the tracking page shows a position.

## 3. Rollback plan

| Problem | Action | Effect |
|---|---|---|
| Positions or lists misbehave after the switch | `node tools/migrate-loads.mjs --project <id> --confirm-project <id> --strict off` | Public positions stop at once. Deliveries continue. Couriers without a list can use the legacy path again |
| Client bug | Redeploy the previous hosting release (Hosting → release history → Rollback) | Rules stay. The old client works with the switch **off** only for couriers **without** a list. A courier who already has a list cannot accept through the old client (rules, take path), so after the migration a client rollback needs a fixed client, not the old one |
| Rules bug | Re-deploy the backed-up rules from the console history | Restores the previous behaviour. Lists stay as data and are harmless |
| Interrupted migration | Re-run the same command | Idempotent |
| A courier locked out after the switch (old cached client) | Ask them to reload the app; or switch off | — |

What rollback does **not** undo: lists already written stay (harmless data); cleared public positions are not restored.

## 4. What is not in this plan

- No production migration was run. No service account was created.
- No deploy of Cloud Functions (Spark).
- No change to `fairPrice` or to the 1.3 distance coefficient.
