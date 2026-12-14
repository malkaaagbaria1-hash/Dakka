# AI Order Assistant — Phase 1 (free, in-browser rule parser)

Status: Phase 1 implemented on `feature/order-assistant`. **Phase 2 (any AI API) is postponed and not implemented.**

## What it does
A collapsible box above the order form ("Quick fill from a message"). The sender pastes a customer message in
Hebrew, Arabic, English or a mix (including colloquial Arabic and Arabic-Indic digits) and clicks **Extract details**.
The parser proposes values for: pickup, drop-off, day, time, courier fee (`price`), phone, cash to collect.

Nothing is written to the form by extraction alone. The user then:
- clicks **Fill empty fields** — only empty fields, and only values with level `high`;
- clicks **Replace** on a conflict row to overwrite a field that already holds a different value;
- clicks **Use** on a suggestion (level `low`), or picks one of several candidates (ambiguous);
- reviews the highlighted fields and publishes with the **normal** publish button. The manual flow is unchanged.

## Cost and platform
- Runs entirely in the browser (`public/order-parse.js`, ~400 lines, no dependencies). ~1.3–1.7 ms per message.
- No paid API, no external AI service, no Cloud Functions, no Blaze upgrade. Works on Firebase Spark.
- Operating cost: zero (no extra Firestore reads or writes; the order write is the existing one).

## Safety rules (enforced in code and tests)
| Rule | How |
|---|---|
| Never guess ambiguous values | Several phones, amount without a role (fee vs cash), decimal amounts, out-of-range values (price 1–2000, cash 0–5000), bare hour without am/pm, weekday equal to today, several days/times, pickup equal to drop-off → no value; candidates are shown for the user to pick |
| Human review before publishing | Extraction never publishes; publishing uses the existing button |
| No silent overwrite | `planApply()` returns `fill` only for empty fields; non-empty → `conflict` needing an explicit Replace click. Untouched default day/time are treated as empty |
| fairPrice never replaces an extracted price | `suggest()` writes the price only if it is empty **and** not marked `data-oa-src="msg"` |
| No geocoding before confirmation | Values are set programmatically (no input events), so Nominatim is not called on extract/fill; it runs only when the user edits an address or publishes (existing behaviour). Verified with a request counter |
| Pasted text not stored or logged | The textarea is outside the form, not a draft field, not in local/sessionStorage; parser module has no `fetch`, storage or `console` (static test). Text is cleared after publishing and on sign-out |
| Safe rendering | Results are rendered with `textContent` / `<bdi>` only |

## Confidence levels
Each field has `level` (`high` / `low` / `none`) and a `score`. **The score is a heuristic indicator, not a calibrated
probability.** It was not fitted to data and must not be read as "x% chance of being right".

## Evaluation methodology
- 200 synthetic messages (no real customer data): **dev** 120 (he 36, ar 36, en 24, mixed 24) and **held-out test** 80
  (he 24, ar 24, en 16, mixed 16), no overlapping texts.
- The test set was written and its SHA-256 recorded (`3086c573…c18cd`) **before** the parser existed; it was never used
  for tuning and was run **once**, after all tuning and UI work were finished. No change was made to the parser after that run.
- Reference time: Monday 2026-12-14 15:00. "Filled" = level `high` (what *Fill empty fields* would write).
- Precision = correct filled / filled. Recall = correct filled / gold values present.
- **Critical error** = a wrong value filled into phone, price, cash, pickup or drop-off.
- Run: `node --no-warnings tests/order-eval.mjs test --errors`.

## Results — held-out test set (80 messages, single run)
| Language | Precision | Recall | Critical errors |
|---|---|---|---|
| Hebrew (24) | 100.0% (55/55) | 90.2% | 0 |
| Arabic (24) | 97.6% (40/41) | 87.0% | 1 |
| English (16) | 97.1% (33/34) | 91.7% | 1 |
| Mixed (16) | 94.3% (33/35) | 86.8% | 2 |
| **All (80)** | **97.6% (161/165)** | **89.0%** | **4** |

Messages with every field right (filled correctly or correctly left empty): 61/80.

Per field (all languages):

| Field | Precision | Recall | Critical |
|---|---|---|---|
| phone | 100% (17/17) | 100% | 0 |
| day | 100% (35/35) | 100% | 0 |
| time | 100% (38/38) | 100% | 0 |
| price (courier fee) | 100% (18/18) | 90.0% | 0 |
| cash | 100% (22/22) | 95.7% | 0 |
| from (pickup) | 83.3% (5/6) | 55.6% | 1 |
| to (drop-off) | 89.7% (26/29) | 66.7% | 3 |

Of 9 `low` suggestions offered, 7 were correct (they are never auto-filled).

Dev set (tuned on, therefore optimistic): precision 100%, recall 96.9%, 0 critical errors.

### The 4 critical errors (all addresses)
| Id | Expected | Filled | Cause |
|---|---|---|---|
| t-ar-13 | دوار الساعة | دوار | "الساعة" (= "the hour/clock") is treated as a time word and ends the address |
| t-en-15 | 22 Weizmann St, Kfar Saba | …, Kfar Saba, customer | trailing comma segment not recognised as non-address |
| t-mx-03 | شارع البحر 9 عكا | على شارع البحر 9 عكا, משלמים | Arabic cue word kept; Hebrew word after the comma kept |
| t-mx-12 | شارع الناصرة 5 | شارع الناصرة 5 ونعطي | attached "و" + verb not recognised as a stop |

These are visible in the review list and highlighted in the form; pickup/drop-off are only filled when empty. They are
still counted as critical because a careless user could publish them.

## Statistical uncertainty (95% Wilson score intervals)
Computed per field value (z = 1.96). **Caveat:** fields of the same message are not independent (one confusing message can
cause several errors), so the real uncertainty is somewhat *wider* than shown. Treat these as lower bounds on uncertainty.

| Measure | Observed | 95% interval |
|---|---|---|
| Precision, all fields | 161/165 = 97.6% | 93.9% – 99.1% |
| Wrong-fill rate, all fields | 4/165 = 2.4% | 0.9% – 6.1% |
| Recall, all fields | 161/181 = 89.0% | 83.5% – 92.7% |
| Messages with ≥1 critical error | 4/80 = 5.0% | 2.0% – 12.2% |
| Address precision (from + to) | 31/35 = 88.6% | 74.0% – 95.5% |
| Address recall (from + to) | 31/48 = 64.6% | 50.4% – 76.6% |
| Precision — he / ar / en / mixed | 100 / 97.6 / 97.1 / 94.3% | 93.5–100 / 87.4–99.6 / 85.1–99.5 / 81.4–98.4% |
| Recall — he / ar / en / mixed | 90.2 / 87.0 / 91.7 / 86.8% | 80.2–95.4 / 74.3–93.9 / 78.2–97.1 / 72.7–94.2% |

The per-language intervals overlap almost completely: **the data do not show that one language is better than another.**
(An earlier draft said "roughly 1–6%" for the wrong-fill rate; the exact interval is 0.9–6.1%.)

## Release gates (required before a production release)
1. **Explicit address confirmation.** Pickup and drop-off taken from a message must be confirmed by the sender with a
   dedicated action (e.g. a per-address "Confirm" checkbox that blocks publishing until ticked) — highlighting alone is not
   enough. Reason: all 4 critical test errors were addresses, and address recall/precision are the weakest measures.
   *Status (M4 stabilization): implemented.* Every pickup or drop-off filled from a message, whether by "fill" or by an
   explicit "replace", gets a checkbox "I checked this address" next to the field. Publishing is blocked until each such box
   is ticked. A manual edit of the field removes the requirement, because the text is then the user's own. The check runs
   before any geocoding or write. Tested: `tests/m4-static.test.mjs` and the browser test `m4-fix-ui` (Arabic, dark mode),
   including a mutation run that removes the gate and is caught. Still needs the team's review (B8).
2. **Independent, team-authored test set.** At least ~150 synthetic messages written by team members who did not see the
   parser or the existing fixtures, covering the real styles they expect (WhatsApp habits, Arabizi, number words, landmark
   addresses), hashed before the run and run once. The figures in this document come from a single author (see
   *Single-author bias*) and must not be presented as production accuracy until that run exists.
3. Re-check compatibility after the integration of PRs #34–#36 (see `docs/INTEGRATION-ORDER.md`).

## M4 stabilization changes (after the held-out run)

Found in the manual emulator demo; fixed with regression tests in `tests/order-parse.test.mjs` (5 new tests, 25/25):
- **Natural Arabic phrasing:** in "من شارع X لشارع Y" / "من شارع X الى شارع Y", the pickup used to swallow the
  drop-off. A direction cue that starts the other address now ends the current one. Hebrew ("מרחוב … לרחוב …") and
  English ("from Herzl St 10 to Jaffa St 5") are handled the same way.
- **Arabic labels:** «التسليم» / «تسليم» / «عنوان التسليم» / «مكان التسليم» are drop-off labels, and «عنوان الاستلام» /
  «مكان الاستلام» are pickup labels. Before, «التسليم:» was not a label, so the drop-off was missed or the word stayed
  inside the pickup.
- **Mixed-language messages:** an Arabic cue before an English address ("من Herzl St 10 الى Jaffa St 5") used to
  leave the drop-off inside the pickup. Every weak direction cue now ends the address before a number or an English
  street name. The new test also covers Arabic/Hebrew/English combinations and checks that a price without an explicit
  delivery-fee role stays unfilled in all three languages.
- **A street word alone** ("دوار", "street") is no longer accepted as an address.
- **Dev set** (120 messages, used for tuning): the results are identical before and after the change (measured).
- **Held-out test set:** **not re-run.** Its figures above were measured **before** these changes. A new run would no
  longer be a held-out result, and the file is unchanged (SHA-256 verified). Release gate 2 still requires a new,
  independent set.

## Dataset integrity
- `tests/fixtures/order-messages-test.json` is unchanged since it was hashed: SHA-256
  `3086c5738ce950c981489f38b454b5825f8324981f622860e28ebd14071c18cd` (checked in the commit and the working copy).
- It must **not** be edited to improve the reported results. Any fix made after this run must be evaluated on a **new**
  held-out set; results on this set after such a fix are no longer held-out results and must be labelled as such.
- `.gitattributes` marks `tests/fixtures/*.json` as `-text` so that Windows line-ending conversion cannot change the bytes
  (and the hash) on checkout.

## Known limitations (measured, not assumed)
- **Addresses are the weak point**: recall 55–67% on the test set; city-only or landmark-only addresses
  ("אילת", "Azrieli Mall", "קיבוץ יגור", "كفر قاسم") are at most suggestions; neighbourhood + city forms are missed.
- Hebrew attached prefixes (ל/מ) on a non-street word → suggestion only (e.g. "להרצל 15").
- Number words for money ("خمسين شيكل") are not parsed → price missed (t-ar-17, t-ar-24); cash missed in t-en-16.
- Arabizi (Arabic in Latin letters) is mostly not understood.
- Day/month order in pure English dates with both parts ≤ 12 → suggestion only.
- **Single-author bias**: the same author (Claude Code) wrote the parser and both message sets. Real customer messages
  will differ; the numbers above are an upper bound, not a production estimate. A test set written by team members
  (synthetic, never tuned on) is recommended before relying on the figures.
- 80 test messages give wide confidence intervals; see *Statistical uncertainty* below.

## Tests
- `npm test` → syntax checks + `tests/order-parse.test.mjs` (20 tests: normalisation, never-throws, fuzz and timing bound,
  ambiguity rules, `planApply`, output formats, no network/storage/console in the parser, i18n key parity, UI privacy).
- Headless browser test (emulator, 390 px, he/ar/en): extract, fill, conflicts, suggestions/ambiguous choices, no geocoding
  after fill, fairPrice not overwriting, nothing in storage, RTL/LTR, no overflow, normal publish — 66/66 passed.
- Compatibility: merged with `feature/smart-feed` (incl. Geohash) and `feature/live-tracking` in a temporary worktree:
  `npm test` passed, rules tests passed (roles; geohash 14/14; tracking 56/56 with an isolated `DAKKA_TEST_PROJECT`),
  UI test 62/62 on the merged build. Merge conflicts were additive only (imports, i18n blocks, test lists).

## Phase 2 (postponed — not implemented)
An optional AI fallback (e.g. Firebase AI Logic or an Anthropic model via a server) needs a separate decision on privacy
(customer text leaving the device), credentials and cost. Nothing in Phase 1 calls or prepares such a service.
