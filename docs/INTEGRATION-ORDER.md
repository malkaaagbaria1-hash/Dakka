# Integration of the open feature PRs — conflicts and proposed order

Status: **proposal only.** Nothing described here has been resolved on any existing branch. Branches and PRs are untouched.

## Branches involved (all based on `main` @ `d4a4a0a`)
| PR | Branch | Target | Notes |
|---|---|---|---|
| #34 | `feature/geohash-feed` | `main` | Geohash fields on orders, bounded radius queries |
| #35 | `feature/smart-feed` | `feature/geohash-feed` | Contains #34; explainable ranking |
| #36 | `feature/live-tracking` | `main` | Tracking links, `tracks` collection |
| (this) | `feature/order-assistant` | `main` | In-browser message parser |

## Measured conflicts
Dry-run merges in temporary worktrees (`git merge --no-commit`, then aborted and removed).

### Smart Feed (#35, includes #34) × Live Tracking (#36)
| File | Hunks | Nature | Resolution |
|---|---|---|---|
| `package.json` | 1 | Both rewrite the `test` script and add their own scripts | Chain both test commands; keep all extra scripts |
| `public/db.js` | 1 | Both add an `import` line at the top (`./geo.js` vs `./tracking.js`) | Keep both imports |
| `public/index.html` | 2 | (a) module imports; (b) both insert an i18n `Object.assign(L.*)` block at the same place | Keep both, one after the other |
| `tests/check-syntax.cjs` | 1 | Both extend the file lists (`geo.js`, `feed-rank.js`, `firestore.indexes.json` vs `track.html`, `tracking.js`, `track.js`) | Union of the lists and of the module checks |

Auto-merged without textual conflict but **needing review**: `firestore.rules`, `firebase.json`.
All conflicts are additive (both sides add lines at the same place); none changes the same logic in two ways.

### Order Assistant × the others
Same files, same additive nature: `package.json` (test script), `public/index.html` (import line, i18n block),
`tests/check-syntax.cjs` (file list). No conflict in `db.js` or `firestore.rules` (Order Assistant does not touch them).

## Checks already run on the 3-way merge (Order Assistant + Smart Feed + Live Tracking, temporary worktree)
- `npm test` (syntax + geo 14 + feed-rank 14 + tracking 8 + order-parse 20 + both i18n tests): passed.
- Rules: `roles.cjs` passed; `geohash-rules.cjs` 14/14; `tracking-rules.cjs` 56/56 (isolated `DAKKA_TEST_PROJECT`).
- Order Assistant UI test on the merged build: 62/62 (publish step skipped: the emulator held the unmerged rules).
- Merged page loads all features (assistant box, tracking dialog and share buttons, feed-mode control), no page exceptions.

**Not yet run on a merged build:** Live Tracking end-to-end flow (22 checks), Geohash manual radius UI test,
Smart Feed benchmark, publish with the merged rules.

## Proposed integration order
1. **#34 Geohash → `main`.** Base of #35; changes the order schema and rules first.
2. **#35 Smart Feed:** retarget to `main` after step 1 (its diff then shrinks to Smart Feed only), merge.
3. **#36 Live Tracking:** on `feature/live-tracking`, merge the new `main`, resolve the 4 files above (union), review the
   auto-merged `firestore.rules` and `firebase.json`, re-run: `npm test`, `tracking-rules.cjs` 56, `roles.cjs`,
   `geohash-rules.cjs`, the tracking e2e flow, a publish test. Merge.
4. **Order Assistant:** merge the new `main` into `feature/order-assistant`, resolve the 3 additive conflicts, re-run
   `npm test`, the UI test **including publish**, and the held-out evaluation (expected unchanged: the parser does not
   depend on the other features). Merge.
5. Multi-Delivery (planned) starts from that `main`.

Why this order: schema/rules changes first (#34), then the feature that depends on them (#35); #36 adds a separate
collection, so it rebases cleanly on top; Order Assistant is client-only and last, so it is re-tested on the final rules.
Each conflict is resolved once, on the later branch, by its owner, with that branch's tests — never on `main` directly.
Every step needs the team's review and approval; nothing is merged by this document.
