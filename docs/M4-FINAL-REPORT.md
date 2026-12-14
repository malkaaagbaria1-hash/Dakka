# M4 — Final integration report (all five features)

Status: **not production-ready.** The release blockers in §5 remain open.
All work is local: branches `feature/multi-delivery` and `security/tracking-single-order`. Nothing was pushed, merged into `main`, deployed or migrated, and no paid service was used.
`main`, PRs #34–#37, `dakka-security-center` and the academic documents are unchanged.

Related documents:
- `docs/M4-SECURITY-REPORT.md`: adversarial review;
- `docs/M4-DEPLOYMENT.md`: deployment checklist, rollback plan, PR merge order;
- `docs/M4-DEMO.md`: local demo.

## 1. What M4 changed

| Branch | Commit | Change |
|---|---|---|
| `security/tracking-single-order` | `f566b52` | Backport of the verified-list gate: `syncLoad()` re-queries after every write and returns the verified list or `null`; `syncLive` shares only with a verified single order; rule `liveAllowed = onlyActive` in every phase (R1); local-only test pause points. It has no Multi-Delivery dependency |
| `feature/multi-delivery` | `abb743d` | Merge of the backport |
| `feature/multi-delivery` | `f78ff90` | Transactional per-courier migration (`reconcile`), verification passes, pre-pass → switch → final pass, Admin adapter module, CLI exit codes, race tests |
| `feature/multi-delivery` | (this commit) | M4 reports, demo seed (`tools/demo-seed.mjs`, emulator only), M2/M3 doc updates |

## 2. Integration and regression tests (measured, local emulator, synthetic data)

All results below were measured in this M4 run unless the "Branch" column says otherwise. The browser tests drove the real `index.html` and `db.js` in headless Edge at 390 px. The scripts are kept outside the repository (scratch), because they need a local browser; their scope is described here.

| Suite | Branch / commit | Result |
|---|---|---|
| `npm test`: syntax, geo 14, feed-rank 14, i18n 102 strings, tracking 8, i18n-tracking 48 strings, node tests (order-parse, route-plan, loads-plan 11, route-view 9, m3-static 5, location-gate 4) | `feature/multi-delivery` `f78ff90` | **62/62** node tests + all script suites passed |
| `test:rules`: roles + geohash-rules | same | roles passed, geohash **14/14** |
| `test:tracking-rules`: roles, tracking-rules, tracking-privacy-rules, multi-delivery-rules | same | **56/56**, **41/41**, **68/68** |
| Mutation: migration write without the transactional merge | same | Caught (`["w1"]` instead of `["w1","w2"]`) |
| Admin CLI and Admin adapter on the emulator (`firebase-admin` 12.7.0, outside the repo) | same | **14/14** |
| `multi-flow` (E2E: acceptance, lists, capacity, tracking links, revocation) | same | **26/26** |
| `m3-ui` (E2E: route card, manual order, navigation, privacy gate, he/ar/en) | same | **47/47** |
| `sec-ui` (E2E: legacy assignment, incomplete or unverifiable list, two-device race in the UI and the API, 3 revocation races) | same | **21/21** |
| `m4-regress` (E2E: he/ar/en direction, 390 px overflow, raw keys, feed modes + near-me, single-order workflow by UI clicks with the switch on, sender confirmation, Order Assistant box in 3 languages, no JS errors, no geocoding or routing requests) | same | **37/37** |
| `m4-demo-check` (`tools/demo-seed.mjs` + the demo claims: Geohash 15/50 km, price mode, route card, solo refusal, capacity "full") | same | **11/11** |
| Security branch alone: `npm test`, rules suites, `multi-flow` 26/26, `sec-ui` 21/21 + mutation of the re-query caught | `security/tracking-single-order` `f566b52` | Passed (measured earlier in M4, before the merge) |
| Order Assistant held-out set | — | Not re-run (it must be run only once). Its SHA-256 was verified unchanged |

**Not tested:** real devices, a real Firebase project (indexes, billing), the `track.html` page states on this exact commit (covered by the static i18n-tracking tests and by `multi-flow` at the data level), and publishing through the Order Assistant with geocoding (blocked by design in the tests).

Notes from the runs:
- Map tiles from `tile.openstreetmap.org` load as before. That is existing behaviour in `main`, not a new external call.
- Refusals of solo orders show the generic "already taken" message (UX gap, not security).
- A failed first attempt of `m4-regress` and of `m4-demo-check` was due to the test scripts (text joined without a separator; calling `connect()` twice on one page), not to the app. Both were fixed in the scripts and re-run.

## 3. Requirement checks

| Requirement | Result | Evidence |
|---|---|---|
| Security branch works on its own, without Multi-Delivery | Yes | On `f566b52` alone: `npm test`, rules suites, `multi-flow` 26/26, `sec-ui` 21/21 |
| Order Assistant: explicit address confirmation | **Not implemented.** The fields are highlighted only; publishing is not blocked until each address is confirmed | `docs/ORDER-ASSISTANT.md` release gate 1; no confirmation control in `public/index.html` → **B1** |
| Order Assistant: independent test set | **Not done.** The held-out set is unchanged (SHA-256 `3086c573…c18cd` verified) but was written by one author | → **B2** |
| Phase 2 (AI API) | Not implemented, by decision | — |
| Estimated arrival times | Still experimental and labelled as estimates (25 km/h, road factor 1.45, 4 min per stop, 10-minute margin) | `m3-static` test, route card note |
| `fairPrice` and the 1.3 coefficient | **Unchanged.** `fairPrice` and `roadKm` are byte-identical to `main` | `git show main:public/index.html` vs `HEAD` |
| Single-order workflows | Unchanged and working: take → picked → request → sender confirms; positions shared with one verified order | `m4-regress` (UI clicks), `multi-flow`, `sec-ui` |
| Mobile (390 px), he/ar/en, RTL/LTR | No horizontal overflow; `rtl` for he/ar, `ltr` for en; no raw keys | `m4-regress`, i18n tests (102 + 48 strings × 3 languages) |
| Spark only | Yes: no Cloud Functions deploy, no Blaze, no paid API. The migration runs with the Admin SDK from a trusted machine. Geocoding and routing are not called by the new code | `docs/SPARK.md`; `m4-regress` external-request counter |

## 4. Firestore read/write overhead

**Measured** means counted on the emulator, or counted directly from the code path. **Estimated** means derived from Firestore's documented billing rules. The emulator reports no billing, so every billable figure below is an estimate.

| Path | Documents read / written (counted) | Billable reads (estimate) |
|---|---|---|
| Geohash feed (#34) | 25–123 documents for 15 km, versus a fixed 100 before (`docs/GEOHASH.md`, emulator `snapshot.size`) | Same as documents, minimum 1 per query; re-subscribe only when the radius changes or the courier leaves the covered area |
| Smart Feed (#35) | 0 extra: switching mode re-ranks loaded data (UI test: no new listeners) | 0 |
| Order Assistant (#37) | 0: runs in the browser | 0 |
| Live Tracking (#36) | See `docs/LIVE-TRACKING.md`: about 490 reads per tracked delivery (one viewer, 30 min) | Estimate. Spark limit ≈ 100 tracked deliveries/day if tracking used the whole quota |
| Acceptance (MD) | Reads: list + each active order + up to 2 tracking docs (only on 1 → several), each order once more inside the transaction. Writes: order(s), contact(s), list | Plus the rule lookups (`get`/`exists`; at most 10 per document and 20 per transaction): estimate +3 to +9 per acceptance |
| `syncLoad()` per change of the active set | Typical (list already correct): 1 query (k active orders, at least 1) + 1 list read. Worst case: 3 queries + 3 list reads + 2 writes | Estimate 2 to 8 reads; it runs only when the set of active orders changes |
| Position write (public / private) | 1 write | Rule lookups: config + list (≈ +2 reads per write). This is the largest recurring overhead of the security fix |
| Route card (M3) | 0 extra: uses the courier's already-loaded orders and private contacts | 0 |
| Migration (operator, once) | Per pass: 2 queries + up to 2 reads per order of multi-order couriers; per courier transaction 1 + candidates (+ positions to clear) | One-off; for 100 couriers with 1–3 orders, an estimated few hundred reads |

Spark quotas: 50k reads, 20k writes and 20k deletes per day, shared by the whole app. Release gate **B4**: measure the real billable reads on a test project before enabling the switch.

## 5. Release blockers (open)

| ID | Blocker | Area |
|---|---|---|
| B1 | Order Assistant: explicit per-address confirmation — **implemented in the stabilization (§7), pending second review (B8)** | Order Assistant |
| B2 | Order Assistant: independent, team-authored test set not yet run | Order Assistant |
| B3 | No client minimum-version gate. Old cached PWAs are locked out of accepting once their courier has a list, so an update window and a release note are needed | Rollout |
| B4 | Billable reads and the `orders(courier, status)` index not verified on a real test project (the emulator enforces neither) | Spark / cost |
| B5 | F10: capacity window for a malicious courier around the switch is detected (exit 4 / `over-cap`), not prevented | Capacity |
| B6 | F11: stale private live position after going from 1 to several orders | Privacy |
| B7 | Real devices (iOS Safari, Android Chrome, PWA background) not tested; headless Edge only | Mobile |
| B8 | Second-person review of `firestore.rules` and of all tests (same author so far) | Security |
| B9 | Merge order and separate review of the security PR (`docs/M4-DEPLOYMENT.md` §1) | Process |
| B10 | Estimated arrival times: team decision whether to show them before real-world calibration | Product |

**Closed in M4:** R1 (private live position for legacy clients), the two-device race, the migration overwrite race, phantom legacy acceptances, and interrupted migrations. Details are in the security report.

## 6. Not done in M4 (by instruction)

- No push, no merge into `main`, no deploy, no production migration, no Blaze, no paid services.
- No change to `fairPrice` or to the 1.3 coefficient.
- No fix for B2 or B6 (B1 was implemented later, see §7). Each needs a team decision or a separate, reviewed change.

## 7. Stabilization after the manual demo (14/12/2026)

Issues reported in the manual emulator demo, fixed on `feature/multi-delivery` with regression tests. All data synthetic.

| Issue (reported) | Root cause | Fix | Test |
|---|---|---|---|
| OA: Arabic "من شارع X لشارع Y" did not split pickup / drop-off | Weak direction cues did not end the current address | A direction cue that starts the other address ends the current one (ar/he/en and mixed) | `order-parse.test.mjs` (5 new tests) |
| OA: «التسليم:» stayed inside the address | Not a known label | Added Arabic pickup / drop-off labels | same |
| OA: "Replace" button white on white in dark mode | `--ink` is near-white in dark mode; text used `var(--ink)` on `var(--ink)` | Dark text on these buttons (also `.hint button`) | `m4-static.test.mjs`, browser contrast 18.61:1 |
| OA: explicit address confirmation (B1) | Not implemented | Per-address checkbox; publishing is refused until every filled address is ticked; a manual edit or reset removes the need | browser `m4-fix-ui` 28/28; mutation caught |
| OA: an Arabic cue before an English address ("من Herzl St 10 الى Jaffa St 5") left the drop-off inside the pickup | Only "to/from" were recognized before English addresses | All weak cues are | `order-parse.test.mjs` (mixed-language test) |
| Route: first leg 4029.1 km | The browser position was far from the synthetic orders; the start position had no validity, age or accuracy check. The distance calculation was correct | `usableStart()`: missing, invalid, stale (> 10 min) or imprecise (> 2 km) positions are not used; the card says so and estimates from the first stop. **No distance cap** (a precise far position is still shown) | `route-view.test.mjs`, browser |
| Route: card did not update after a position change | No re-render on position updates | Re-render on each position and every 60 s | browser |
| Route: stop numbers invisible in dark mode | Same `--ink` cause | Dark text | browser contrast 14.68:1 |

The OA dev set (120 messages) gives identical results before and after these changes (measured). The held-out set was **not re-run** (see `ORDER-ASSISTANT.md`).

**Tests after the stabilization (measured, local emulator):**

| Suite | Result |
|---|---|
| `npm test` (node unit tests) | 73/73, plus geo 14, feed-rank 14, i18n 102, tracking 8, i18n-tracking 48 |
| Rules: roles, geohash, tracking, tracking-privacy, multi-delivery | all passed; 14, **63** (7 new cancellation checks, mutation caught), 41, 68 checks |
| Browser: multi-flow, m3-ui, sec-ui, m4-regress, m4-demo-check, migration CLI | 26/26, 47/47, 21/21, 37/37, 11/11, 14/14 |
| Browser: OA and route fixes (`m4-fix-ui`) | 28/28 (re-run after the mixed-language fix) |
| Browser: live tracking, 3 contexts (`m4-track-ui`) | 28/28: anonymous page, live update, coarse position, 2 orders → no position (20 s, no public or private writes), back to 1 order, expiry, rotation, revocation, completion |

The full browser regression ran before the mixed-language parser fix; after it, `npm test`, `m4-fix-ui` and the rules suites were re-run.

**Live tracking, measured:** the first position appears 105–108 s after a first link (by design: the courier re-reads the token every 120 s), 58 s after a renewed link.

**Not covered here:** real devices (B7), billable reads (B4), a second reviewer (B8), an independent OA test set (B2).
