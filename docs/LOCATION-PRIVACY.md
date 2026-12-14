# Single-order location privacy (security fix)

Branch: `security/tracking-single-order`, based on `feature/live-tracking` (PR #36). Local only; not pushed, merged or deployed.

## 1. The problem

A courier with more than one active order used to share a position with every one of those customers at once.

- `syncLive()` in `public/index.html` called `setLive` for every `taken`/`picked` order, and `shareTrack` for every `picked` order, on each GPS update.
- So customer A could watch the courier drive to customer B's address, and the reverse. A could also infer B's rough location and delivery time.
- This exists today, independently of Multi-Delivery: nothing in main stops a courier from accepting a second order.
- It affects two channels:

| Channel | Who sees it | Precision |
|---|---|---|
| `orders/{id}/live/pos` | The order's parties (sender and courier) | Precise |
| `tracks/{token}` | Anyone holding the Live Tracking Link | Coarse, 0.002° grid |

The fix enforces the privacy in Firestore rules, not only in the client.

## 2. The rule

A courier's position may be published for an order **only while that order is the courier's only active order** (`taken` or `picked`). With several active orders, nobody gets a position.

This is the "disable location sharing in ambiguous multi-order situations" fallback. Choosing which order is the "next stop" and sharing only with that customer would need the rules to trust a courier-supplied route, which they cannot verify.

So the rules accept **no next-stop field at all**. Extra fields in the list or in a position write are rejected.

## 3. How the rules know "only active order"

Rules cannot run queries, so they cannot count a courier's active orders. The fix keeps a list per courier:

```
loads/{courierUid} = { ids: [orderId, ...] }    // the courier's active orders; readable only by that courier
config/rollout     = { loadsStrict: bool }       // rollout switch; admin SDK only
```

| Rule | Enforcement |
|---|---|
| Accepting an order | After the switch, or once the courier has a list, the order must be in the list after the transaction (`getAfter`). The list is written in the same transaction as the acceptance. |
| Writing the list | Only by the courier, with the field `ids` only. Every new entry must really be an active order of this courier (`getAfter` on each order). No active order may be dropped (checked on the first five old entries). At most 3 entries. A longer list, possible only from the admin migration, may only shrink. No delete. |
| Public position (`tracks`) | Allowed only if the switch is on **and** the list is exactly `[thisOrder]`. |
| Private live position (`live/pos`) | Allowed if the list is exactly `[thisOrder]`. A courier with no list keeps the old behaviour **only before the switch** (see residual risk R1). |
| Stale snapshot | When a list goes from one active order to several, the same write must also remove that first order's public position. Otherwise the list write is denied. The position counts as removed if `pos == null`, the link is `ended`, or the link has expired. An already-open listener receives the cleared document, so no stale coordinate stays readable once the courier holds two orders. |

**Why the switch?** Before every client writes the list, a courier could accept a second order through an old client without updating the list. The list would then be incomplete, and the rules would wrongly see "one order".

- Until the switch is on, **no public position is published at all**: not even for a single order.
- After the switch, every acceptance must update the list, so an incomplete list can only come from a forged write. Forged writes are blocked by the "no active order may be dropped" check.

## 4. Client changes (`public/db.js`, `public/index.html`)

**Accepting an order (`take`)**
- Reads the list, or, if the courier has none, queries the courier's active orders.
- Refuses a fourth active order. It returns `'full'`, and the app shows a message in he/ar/en.
- Writes the acceptance and the list in one transaction.
- On the move from one order to several, clears the first order's public position in the same transaction.
  - If clearing fails because the link was revoked or ended meanwhile, it retries without the clear, so tracking never blocks an acceptance.
  - If the rules still reject it, the acceptance fails as before.
- Falls back to the previous acceptance only when the courier has no list and the rules refuse the list. That covers rules not yet deployed and the transitional phase. After the switch the rules refuse that path too, so it is never a bypass.

**Keeping the list current (`syncLoad`)**
- Removes finished orders from the list. It never adds.
- Runs only when the courier's set of active orders changes, so there is no extra read per snapshot.

**Sharing (`syncLive`)**
- Shares a position only while exactly one order is active. The rules enforce the same condition independently.

## 5. Rollout and rollback

1. Deploy the rules (switch off). Old and new clients keep working.
   - Public positions are off for everyone.
   - Private live positions keep the old behaviour for couriers without a list.
2. Release the new client. New clients create and maintain lists.
3. Run the admin migration (planned in M2): write the true list for every courier with active orders.
4. Turn the switch on (`config/rollout.loadsStrict = true`, admin SDK).
5. Run the migration again as a reconciliation pass. It catches acceptances made by old clients between steps 3 and 4.

**Rollback:** set `loadsStrict = false`. Public positions stop again; deliveries are unaffected.

## 6. Threat model and residual risks

| Threat | Result |
|---|---|
| Outdated or buggy client shares with every customer | Blocked by the rules (positions need a single-order list) |
| Malicious courier forges a shorter list to look "single" | Denied: active orders cannot be dropped |
| Malicious courier adds someone else's order to the list | Denied: every entry must be an active order of this courier |
| Forged "next stop" fields | Denied: the list and the position documents accept only their fixed fields |
| Courier turns the switch off, or reads it | Denied |
| Customer or visitor reads a courier's list | Denied |
| Stale public position after taking a second order | The first order's position must be cleared in the same write; open listeners receive the cleared document |
| Two couriers accept the same order at once | Exactly one succeeds (transaction) |

**Residual risks (not fixed by rules):**

- **R1. Before the switch:** a courier **without** a list (old client) still writes private live positions for every active order, as before. This affects only the order's parties and the precise `live/pos` channel. It ends with the switch.
- **R2. Snapshots already delivered** cannot be recalled (unchanged from LIVE-TRACKING.md §8).
- **R3. A malicious courier** can always share their location by other means (they already have each customer's exact address). The rules protect customers from honest-but-outdated clients and from other customers. They cannot stop a courier who wants to leak.
- **R4. Lists longer than five entries** (impossible through the client; only if the migration finds such a courier) are checked for dropped orders on the first five entries only. The migration must flag such couriers for manual handling.
- **R5. (Resolved in M3.)** The race in which a link is revoked or rotated between the client's pre-read and its transaction is now tested deterministically end to end, through a local-only test pause point. See [MULTI-DELIVERY-M3.md](MULTI-DELIVERY-M3.md) §4.
- **Client verification (M3).** The client shares only when the list has been verified against the server's active orders. An incomplete or unverifiable list means no sharing (MULTI-DELIVERY-M3.md §3).

## 7. Tests (local emulator, synthetic data only)

| Suite | Result |
|---|---|
| `tests/tracking-privacy-rules.cjs` (new): transitional phase, switch on, stale snapshot (including an already-open listener), simultaneous active orders, forged lists and next-stop fields, the switch, visitor reads, legacy acceptance before and after the switch, an over-cap migrated list, a race on the same order, batch acceptance up to 3 | 41/41 checks passed |
| `tests/tracking-rules.cjs`: setup now turns the switch on and gives the courier a single-order list | 56/56 checks passed |
| `tests/roles.cjs` | Passed |
| `npm test` | Passed |
| End-to-end through the real `public/db.js` in headless Edge (scratch script, not in the repo) | 25/25 passed |

The end-to-end run covered:
- transitional and strict phases;
- the second order clearing the first order's position;
- no public or private position with two orders;
- a third order accepted, a fourth refused with `'full'`;
- pruning back to one order and sharing again;
- acceptance after a revoked link;
- a new courier creating a first list after the switch.

**Run:**

```
firebase emulators:exec --only firestore --project demo-dakka "node tests/roles.cjs && node --no-warnings tests/tracking-rules.cjs && node --no-warnings tests/tracking-privacy-rules.cjs"
```

## 8. Firestore reads: measured and estimated

**Measured** (client document reads, per acceptance):

| Courier state | Reads |
|---|---|
| Has a list | 1 list read + 1 read per active order + up to 2 track reads (only on 1 → several) |
| No list yet | Above + 1 query (one read per active order returned) |

Inside the transaction, every order is read once more.

**Estimated, not measured:** rule `get()`/`exists()` calls may be billed as reads.
- A position write now also reads `config/rollout` and `loads/{uid}`: about +2 billed reads per public position write.
- With one write every ~30 s, that is about +240 reads per tracked courier-hour, against the Spark daily quota of 50,000 reads.
- The emulator does not report billing, so this must be confirmed on a test project before release.
