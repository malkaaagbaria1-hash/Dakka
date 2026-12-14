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
- 80 test messages give wide confidence intervals (e.g. 4/165 errors ≈ 2.4%, 95% Wilson interval roughly 1–6%).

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
