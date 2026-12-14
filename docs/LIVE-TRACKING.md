# Live Tracking Link

A sender can give the end customer a link to follow one delivery **without an account**. The customer sees the delivery status. While the courier is on the way, the customer also sees the courier's **approximate** position (about 200 m). The feature runs entirely on Firebase **Spark**: there are no Cloud Functions and no scheduled jobs.

Status: implemented on `feature/live-tracking`, tested locally on the Firebase emulators with synthetic data only. **Not deployed.**

## 1. Approved scope (V1)

| Decision | Value |
|---|---|
| Default link lifetime | 6 hours |
| Maximum link lifetime | 24 hours (enforced by the rules) |
| When a position is visible | Only while the order is `picked` and the courier has not yet requested delivery confirmation |
| Position precision | Snapped to a 0.002° grid (about 200 m); enforced by the rules, not only by the client |
| ETA | Not in V1 |
| Languages | Hebrew, Arabic, English (public page and sender dialog) |

## 2. User flow

1. **Sender.** In "My orders", the menu of an `open`, `taken` or `picked` order offers **Tracking link for the customer**. The dialog can:
   - create a link (6 h);
   - copy it, send it via WhatsApp or the native share sheet;
   - create a new link, which revokes the old one atomically;
   - revoke it.
2. **Customer.** Opens `https://<host>/track.html#t=<token>&l=<he|ar|en>`. There is nothing to install and no sign-in. The page shows three steps (waiting, assigned, on the way), the link's expiry time and, only while on the way, a map with a 200 m circle.
3. **Courier.** The app mirrors the real order state to the public document: taken leads to `assigned`, picked leads to `onway`. While the order is `picked`, the courier's existing live-location loop also sends a coarsened position at most every 30 s. A note on the courier's job card says that an approximate position may be shared with the customer.
4. **End of access.** Access ends when the delivery is confirmed, the order is cancelled, the link is revoked or rotated, or the link expires. The page then shows "This link is not available" and removes the map.

## 3. Data model

| Path | Who can read | Content |
|---|---|---|
| `tracks/{token}` | Anyone holding the exact token (`get` only, `list` denied) | `status` (`waiting`/`assigned`/`onway`/`ended`), `pos` (`{lat,lng}` on the grid, or `null`), `posAt`, `expiresAt` |
| `trackKeys/{token}` | **Nobody** (client reads denied) | `orderId`, `by` (owner uid), `revoked`, `createdAt` |
| `orders/{id}/private/track` | Order owner and assigned courier | `token`, `expiresAt` (one active link per order) |

**Public metadata is minimal.** The public document contains no order id, no user id, no names, phone numbers or addresses, and no price. Its document id is the token itself. The link between token and order exists only in `trackKeys`, which no client can read.

**Token.** 16 random bytes from `crypto.getRandomValues`, base64url-encoded (22 characters, 128 bits). Both the client and the rules check it against `^[A-Za-z0-9_-]{22}$`. Guessing is infeasible, and enumeration is impossible because `list` is denied.

## 4. Security rules (server-side enforcement)

All of the following are enforced by `firestore.rules`, not only by the client.

**Public read (`tracks/{t}` get).** Allowed only if all of these hold:
- the document is not `ended`;
- `expiresAt` is in the future (server time);
- `trackKeys/{t}.revoked == false`;
- the **real** order status is still `open`, `taken` or `picked`.

**Creation (owner only, one batch).** Three writes go together, and each one validates the others using `getAfter`/`existsAfter`:
- `trackKeys/{t}`: by the owner, not revoked, `createdAt` within ±5 min of server time;
- `tracks/{t}`: `pos`/`posAt` null, `expiresAt` within (now + 60 s, now + 24 h + 60 s], and `status` must equal the public state of the real order;
- `orders/{id}/private/track`: points to the new token with the same `expiresAt`.

Only an owner who is not blocked can create a link, and only on an order that is open, taken or picked.

**Rotation and revocation are atomic.** `private/track` can only be changed if, *after the batch*, two things are true: the old token's key is `revoked`, and its public document is `ended` with `pos == null`. Without that, the batch is rejected (tested). A key can only go from `revoked: false` to `true`, never back. A blocked owner can still revoke.

**Courier updates.** Only the order's assigned courier can update the public document, and only if:
- the courier is not blocked;
- the link is not ended, revoked or expired;
- only `status`, `pos` and `posAt` change;
- the new status mirrors the real order (`taken` gives `assigned`; `picked` gives `onway`).

A position is accepted only if all of these hold:
- the order is `picked`;
- `deliveryRequestedAt` is absent;
- both coordinates are on the 0.002° grid;
- the coordinates are valid;
- `posAt` is within ±60 s of server time;
- `posAt` is at least 25 s after the previous one (throttle).

**Owner end.** The owner can always set `ended` with the position cleared. Nobody can delete a document.

## 5. Ending access, and open listeners

**Measured on the emulator:** Firestore re-evaluates the read rule for an open listener whenever the listened document changes. The results printed by `tests/tracking-rules.cjs`:

| Scenario | Events received by an already-open listener |
|---|---|
| Owner revokes the link | `error: permission-denied` (no data with the position) |
| Delivery requested, then owner confirms delivery | `data: onway` (the position is already cleared), then `error: permission-denied` |
| Link expires, and the client **ignores its local timer** | `data`, `data + pos`, then `error: permission-denied` at the next change; after expiry the courier's writes are denied, so no new position is ever delivered |

**Clearing cached location.**
- **Public page.** On any error, `ended`, expiry (via the local timer) or a stale position (older than 3 min), the page:
  - removes the marker and the circle;
  - hides the map;
  - unsubscribes;
  - drops the position from memory.

  Firestore runs with its default **memory** cache, so nothing is persisted on the device.
- **Server.** Every revocation or end writes `pos: null` in the same batch. The rules require that write, so the last position does not stay in the database after access ends.

A real browser test confirmed this: a page left open showed the map and two markers. After the owner revoked the link, the same page showed "not available", the map was hidden, there were 0 markers, no coordinates remained in the DOM and no JS errors occurred.

## 6. Tracking can never break the delivery workflow

- Every tracking side effect is best effort. Errors are caught and logged as `tracking (ignored)`, and each tracking step is bounded to 4 s.
- **A bug found and fixed during testing.** A tracking write denied by the rules while an order write was in flight on the same Firestore connection made the **order write** report `PERMISSION_DENIED`, even though the server had applied it. It reproduced 3 out of 3 times, with `requestDelivery` right after a denied tracking write.
- **The fix.** Order-state writes (`take`, `picked`, `requestDelivery`, `delivered`, `cancel`) and tracking writes now run one after another in a single lane on the client. The lane is released after at most 4 s even if a write is still pending (for example offline), so nothing can queue forever. After the fix the same scenario passed 3 out of 3 times, and the full end-to-end flow passed 22 out of 22.
- **The failure scenario test.** A link whose public document is broken out of band, so that every tracking write is denied. Take, pickup, delivery request and confirmation all still succeed, and the order ends up `delivered`.

## 7. External scripts, providers and leakage review

**Content Security Policy** (`track.html`, meta):
- `default-src 'none'`;
- scripts only from `'self'`, `www.gstatic.com` (Firebase SDK 10.12.2) and `unpkg.com` (Leaflet);
- images only from `tile.openstreetmap.org`;
- network only to Firestore, plus the local emulator address, which is unused in production;
- `base-uri`, `form-action` and `object-src` are `'none'`.

**Leaflet 1.9.4.** Loaded lazily, only when a position exists, with **Subresource Integrity** (`sha256`, computed from the published files) and `crossorigin=anonymous`.

**Pre-existing finding, outside this feature's scope.** The main app (`public/index.html`, lines 3042-3043) loads the same Leaflet files from unpkg **without SRI**. Recommended follow-up: add the same `integrity` values there.

**OpenStreetMap tiles.** The OSM tile usage policy requires attribution (shown) and a valid Referer from web pages, and does not allow heavy use. Tile requests send only the origin (`strict-origin`), never the path or the token. For production traffic beyond light use, plan a tile provider with an agreement.

**Third parties see the customer's IP address:**
- Google (gstatic, Firestore);
- unpkg (Leaflet);
- OSM (the requested tiles reveal the approximate map area).

**Token leakage.**
- The token is in the URL **fragment** (`#t=`). Browsers never send fragments to servers or in the `Referer` header, so it does not appear in hosting, CDN or tile-server logs.
- The page also sets `referrer: no-referrer` and `noindex`.
- `firebase.json` adds response headers for `/track.html`: `no-referrer`, `noindex`, `no-store`, `nosniff`, `frame-ancestors 'none'`. These headers are configured and the JSON is valid, but **the local hosting emulator did not apply any custom headers**, including the existing service-worker header from `main`. They must be checked on a preview channel before release.
- **Remaining exposure.** Anyone who receives the link can use it until it ends: forwarding, browser history, screenshots. Mitigations: the lifetime is at most 24 h, rotation and revocation are instant, and access ends automatically on delivery or cancellation. WhatsApp link previews fetch the URL without the fragment, so a preview never sees the token's data.

**XSS.**
- The page renders only fixed translated strings and numbers, through `textContent`; there is no `innerHTML`.
- The fragment parser accepts only a strict token and a whitelisted language. Unit tests cover an XSS-like fragment.
- The sender dialog builds the WhatsApp URL with `encodeURIComponent`.

**Unauthorized access.** Tested with negative cases:
- visitors cannot read the order, `private`, `live` or `trackKeys`;
- listing `tracks` is denied;
- non-owners cannot create or revoke links;
- other couriers cannot write positions;
- blocked couriers cannot write;
- positions off the grid or too frequent are rejected.

## 8. Honest limitations

1. **A position already delivered cannot be recalled.** A malicious client that saved a snapshot keeps it. The rules only guarantee that **no new data** is delivered after access ends.
2. **An open listener is re-checked only when the document changes.** When the order becomes `delivered` or `cancelled`, the owner's app ends the link right away. If that best-effort step fails (for example, the owner goes offline):
   - a new read is still denied, because the rule checks the real order status;
   - the courier can no longer write positions;
   - but an already-open listener keeps its last snapshot. That snapshot carries no position after a delivery request, because the request clears it.
3. **Expiry with no further writes.** The same applies: an open listener of a malicious client keeps its last snapshot. The honest page hides it through its local timer.
4. **Same-instance cache.** In tests, a `getDoc` issued on an SDK instance that already has an open listener was answered from that listener's cache. The security tests therefore use a fresh client for every check.
5. **Courier truthfulness.** The rules enforce the grid, the rate and freshness, but cannot verify that the position is real. A modified courier client could send a false position, but never a more precise one.
6. **No TTL on Spark.** Firestore TTL deletion requires a billing account. Expired and ended documents therefore remain, about 0.3 KB per link across three documents. They are unreadable through the rules. Cleanup needs controlled admin maintenance, or a TTL policy on `tracks` and `trackKeys` after a move to Blaze.
7. **Background tracking.** There is no background location in a PWA. The position updates only while the courier's app is open, and the page then shows "the location is not available right now".
8. **Several active orders (fixed on `security/tracking-single-order`).** A courier with several active orders used to share a position with every one of those customers. Positions are now allowed only while the order is the courier's only active order, enforced by the rules: see [LOCATION-PRIVACY.md](LOCATION-PRIVACY.md).

### Delay before the first position (measured in M4)

- The courier's device re-reads the link token at most every 120 s, and writes a position at most every 30 s. This keeps reads low.
- So a new or renewed link can take up to about 2.5 minutes to show a position. Until then the page says the position will appear.
- Measured in the M4 browser test (`m4-track-ui`, emulator):
  - **105 s and 108 s** for a first link (two runs);
  - **58 s** for a renewed link. After a failed write, the client re-reads the token sooner.
- Shortening this means more reads; that is a product decision, not a bug.

## 9. Firebase quotas and operating cost

### Verified figures

Checked on 14 December 2026:
- Spark (no-cost) quotas per day: **50,000 document reads, 20,000 writes, 20,000 deletes**, and 1 GiB stored. They reset around midnight Pacific time.
- **On Spark, exceeding a quota stops the product** until the reset. Blaze includes the same free allowance.
- **TTL deletion requires billing**, so it is not available on Spark.
- Standard edition prices: **$0.03 per 100k reads, $0.09 per 100k writes, $0.01 per 100k deletes**. The pricing page announces changes effective 1 September 2026, so re-check the live page before any budget decision.

Sources:
- [firebase.google.com/docs/firestore/quotas](https://firebase.google.com/docs/firestore/quotas)
- [firebase.google.com/docs/projects/billing/firebase-pricing-plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)
- [cloud.google.com/firestore/pricing](https://cloud.google.com/firestore/pricing)
- [docs.cloud.google.com/free/docs/free-cloud-features](https://docs.cloud.google.com/free/docs/free-cloud-features)

### Estimate per tracked delivery

Assumptions: one link, one customer viewer, 30 minutes in `picked`. Rule `get()`/`exists()` calls are billed as reads.

| Operation | Writes | Reads (documents + rule lookups) |
|---|---|---|
| Create link (batch of 3) | 3 | ≈ 5 |
| 3 state mirrors (`assigned`, `onway`, delivery requested) | 3 | ≈ 18 (token lookup + users/blocked/key/order checks) |
| Position updates: 60 in 30 min | 60 | ≈ 240 (4 rule lookups each) |
| Courier token re-check every 2 min while picked | 0 | ≈ 30 |
| End on delivery or cancellation (batch of 3) | 3 | ≈ 8 |
| Customer page: initial read + about 63 updates | 0 | ≈ 190 (document + key + order for each delivered snapshot) |
| **Total** | **≈ 69** | **≈ 490** |

These are **estimates** from the rule structure, not billing measurements. The emulator does not report billable reads. Every extra viewer adds about 190 reads. Fewer minutes in `picked` lower all the counts proportionally.

**Spark capacity** (if tracking used the whole quota): 50,000 / 490 ≈ **100 tracked deliveries per day**. Reads are the limit; writes would allow about 290. In practice the rest of the app shares the same quota, so the real number is lower. A quota overrun on Spark would stop **all** Firestore access for the app until the reset. That is a reason to watch usage before enabling the feature widely.

**Blaze example:** 1,000 tracked deliveries per day.
- Reads: (490k − 50k free) × $0.03 / 100k ≈ $0.13 per day.
- Writes: (69k − 20k free) × $0.09 / 100k ≈ $0.04 per day.
- Total: about **$0.18 per day, or about $5 per month**, before storage. Storage grows by about 0.3 MB per day without cleanup.

## 10. Test results (local emulator, synthetic data only)

| Suite | Result |
|---|---|
| `npm test`: syntax checks, including `track.html`, `track.js`, `tracking.js` | Passed |
| `tests/tracking.test.mjs`: token format and 100k uniqueness, TTL bounds, coarsening on 20k points, state mapping, strict fragment parsing including XSS-like input, view privacy, string parity | 8/8 passed |
| `tests/i18n-tracking.test.cjs`: app strings in he/ar/en, scripts and placeholders | 48 strings checked |
| `tests/tracking-rules.cjs`: security rules, including open listeners and a client that ignores its timer | 56/56 checks passed |
| `tests/roles.cjs`: existing role and delivery rules, still passing with the new rules | Passed |
| `tests/tracking-privacy-rules.cjs`: single-order location privacy (see LOCATION-PRIVACY.md) | 41/41 checks passed |
| End-to-end through the real `public/db.js` in a browser: create, rotate, take, pickup, position, delivery request, delivery, revoke, cancel, plus the failure scenario | 22/22 passed |
| Public page in a headless browser: 6 link states (waiting, assigned, on the way with position, revoked, ended, expired) × 3 languages | 18/18 rendered as expected; no coordinates in the DOM except for the active link; no CSP or JS errors |
| Live revocation in an open browser page | Map and markers removed, "not available" shown |
| Sender dialog in the real app (he/ar/en, 390 px): create, rotate, revoke | Passed, no exceptions |
| Compatibility: Geohash (#34) + Smart Feed (#35) + Live Tracking merged in a temporary worktree | Unit tests, i18n, `roles.cjs`, `geohash-rules.cjs` (14/14) and `tracking-rules.cjs` (56/56) all passed. The merge conflicts were only adjacent lines (imports, string blocks, test lists). Neither branch was modified |

To run the rules suites locally, start the emulators and use a separate test project, so the demo data is not wiped:

```
firebase emulators:exec --only firestore --project demo-dakka "node tests/roles.cjs && node --no-warnings tests/tracking-rules.cjs && node --no-warnings tests/tracking-privacy-rules.cjs"
# or, against an already-running emulator:
DAKKA_TEST_PROJECT=demo-dakka-tests node --no-warnings tests/tracking-rules.cjs
```

## 11. Before release

- Check the hosting headers for `/track.html` on a **preview channel**.
- Add SRI to the Leaflet loader in `index.html` (pre-existing finding).
- Decide on the tile provider for production volume.
- Decide on the cleanup procedure for expired documents (admin maintenance on Spark, or TTL after a move to Blaze).
- Monitor daily Firestore reads after enabling the feature, because the Spark quota is shared with the whole app.
