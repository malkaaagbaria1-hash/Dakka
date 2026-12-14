# M4 — Adversarial security review (location privacy, capacity, migration)

Status: local review on `feature/multi-delivery`, backported where relevant to `security/tracking-single-order`.
Everything was tested on the local emulator with synthetic data. Nothing was deployed or pushed.
All tests were written by the same author as the rules, so a second-person review is still required (§5, B8).

## 1. Threat model

| Actor | Can do | Cannot do |
|---|---|---|
| Malicious client (any signed-in user) | Send any write the rules accept; skip client checks; replay requests | Read or write another courier's list or the switch; run queries inside rules |
| Malicious courier | All of the above, for their own orders and their own list | Hide an order **after** it is in their list (the rules check the first 5 entries) |
| Legacy client (old cached PWA) | Accept through the legacy path while the switch is off and the courier has no list | Write lists; accept once the switch is on or once its courier has a list |
| Two devices of one courier | Accept concurrently | — |
| The migration operator (Admin SDK) | Bypasses the rules | — (the tool is limited to reading orders and writing lists, positions and the switch) |

A malicious courier can always disclose information they already hold, such as their own position or the address of an order they carry. That is inherent (R3) and is not counted as a bypass. The review asks whether a **following** client, or a third party, can be pushed into an unsafe state.

## 2. Findings

| ID | Scenario | Result before M4 | Fix | Evidence | Status |
|---|---|---|---|---|---|
| F1 (R1) | Legacy client without a list writes the **private** live position while holding several orders | Allowed while the switch was off | Rule `liveAllowed(id) = onlyActive(id)` in every phase | `tracking-privacy-rules.cjs` c2 (now a denial), 41/41 | **Closed** |
| F2 | Two devices: the old device accepts between the new client's query and its list write, so the list misses an order | An incomplete single list could allow a position | `syncLoad()` re-runs the query after **every** write and returns the verified list or `null`. The position is shared only if the verified list equals the single active order | `sec-ui` (UI and API level); mutation without the re-query caught (`["A6"]` instead of `["A6","B6"]`) | **Closed** |
| F3 | Revocation races (link revoked during a write) | — | Existing rules plus the client gate | `sec-ui`, 3 variants | **Closed** |
| F4 | Incomplete or unverifiable list (missing entry, non-string entry, read failure) | — | Client repairs it where the rules allow. Otherwise `null`, meaning no sharing | `sec-ui`, `location-gate.test.mjs` 4/4 | **Closed** |
| F5 | **Migration overwrite race:** the migration writes a list planned a moment earlier and drops an order the client added meanwhile. The resulting single-entry list allows a position | Possible (blind `set`) | One transaction per courier (`reconcile`): it re-reads the list and every candidate order, keeps every active entry, and never overwrites blindly | `multi-delivery-rules.cjs` checks the list **right after the write**. Mutation (blind write) caught: `["w1"]`. Admin adapter 14/14 | **Closed** |
| F6 | **Phantom legacy acceptance** between the migration and the switch (missed until a manual re-run) | Needed a manual second run | `--strict on` runs pre-pass (switch off) → switch → final pass with verification, in one command | `loads-plan.test.mjs`, `multi-delivery-rules.cjs`, CLI 14/14 | **Closed** |
| F7 | Interrupted migration | Re-run needed | Idempotent; exit code 1 or 4 means re-run. Verification passes | All three suites | **Closed** |
| F8 | Over-cap or too-long legacy courier | — | True list written and flagged. Exit 3 (switch refused) for > 5; exit 4 and `capacityEnforced: false` for > 3 | CLI 14/14, rules 68/68 | **Closed (detected)** |
| F9 | Concurrent acceptance (overlapping batches; one courier on two devices) | — | Transactions plus rules | `multi-delivery-rules.cjs` | **Closed** |
| F10 | Malicious courier with a **legacy** order accepted in the seconds between the pre-pass and the switch self-creates a list omitting it | — | Cannot be prevented by rules (no queries). The final pass keeps both orders and reports `over-cap` / exit 4 | Unit test, rules test | **Open, detected only → B5** |
| F11 | **Stale private live position:** when a courier goes from 1 to several orders, `orders/{id}/live/pos` stays at its last value. The sender of the first order still sees it, marked with its age, and the "km left" is computed from it | — | Not fixed. The rules deny deleting `live/pos`, because a delete has no `request.resource`. Proposed fix: allow the assigned courier to delete it; the client deletes it when its verified list grows beyond 1 | Code review (rules line `match /live/{doc}`; `openTrack` in `index.html`) | **Open → B6** |
| F12 | Stale **public** position (`tracks/{token}`) when going 1 → several, including legacy leftovers | — | `trackCleared` is required on 1 → several; the migration clears leftovers for multi-order couriers | `tracking-privacy-rules.cjs`, `multi-delivery-rules.cjs` | **Closed** |
| F13 | Forged lists: open order, non-string entry, extra field, foreign list, delete, emptying, replacing to make room | — | Rules (`idOk`, `keptOk`, `hasOnly`) | `multi-delivery-rules.cjs` | **Closed** |
| F14 | Direct-delivery (`solo`) order: legacy acceptance, batching, changing `solo` | — | Rules (`noSoloBatch`, immutable `solo`, legacy take denied for solo) | `multi-delivery-rules.cjs` | **Closed** |

## 3. Can migration or rollout create a temporary bypass?

| Phase | Privacy (positions) | Capacity |
|---|---|---|
| Rules deployed, switch off | **No public position** (`posAllowed` needs the switch). Private live position only with a single-entry list (F1) | **Not enforced** for couriers without a list (legacy path) |
| Pre-pass running (switch off) | Same. Lists are reconciled transactionally (F5), so no transient incomplete single list | Couriers get their list one by one; each is then limited to the list path |
| Between the pre-pass and the switch (seconds) | Same | A legacy acceptance is still possible for a courier who had **no** active order at the pre-pass. It is caught by the final pass (F6) |
| Switch on, final pass running | Public positions only with a verified single list. A courier with legacy orders and no list yet gets **no** position (fail closed) | Legacy path closed. F10 window until that courier is reconciled |
| Final pass verified, `capacityEnforced: true` | Enforced | Enforced for every client that follows the protocol. F10 is detected, not prevented |
| Rollback (`--strict off`) | Public positions stop; private positions keep single-list behaviour | Legacy path open again for couriers without a list |

**Conclusion.** No phase lets an honest client share a position while holding several orders. Capacity is **not** claimed before `capacityEnforced: true`. F10 and F11 remain open; they are listed as release blockers B5 and B6.

## 4. Tests run for this review (measured, local)

See `docs/M4-FINAL-REPORT.md` §2 for the complete table with branches and counts.

## 5. Release blockers from this review

| ID | Blocker | What closes it |
|---|---|---|
| B5 | F10: the capacity window for a malicious courier around the switch is detected, not prevented | Team decision to accept it as detected-only, with an operational procedure for exit 4 / `over-cap`. Alternative: pause acceptances during the switch |
| B6 | F11: stale private live position after going from 1 to several orders | Implement the proposed rule and client change on the security branch, with tests, or explicitly accept the risk |
| B8 | Second-person review of `firestore.rules` and of these findings | Review by a team member who did not write the rules |
