# Local demonstration of the five features (emulator only)

Everything runs on this computer against the Firebase emulators, with synthetic data. It needs no Firebase project, no Blaze plan and no paid API.
Branch: `feature/multi-delivery` (it contains #34–#37, the security fix and Multi-Delivery).

## 0. Start

```bash
npm ci                                                                        # once
firebase emulators:start --only hosting,auth,firestore --project demo-dakka   # terminal 1, keep open
node tools/demo-seed.mjs                                                      # terminal 2, once per emulator start
```

- Open `http://127.0.0.1:5000`, with the browser's device toolbar at 390 px (phone).
- On `localhost`/`127.0.0.1` the app connects to the emulators automatically.
- Accounts (password `Demo1234!`): `sender1@demo.test`, `sender2@demo.test`, `courier1@demo.test`, `courier2@demo.test`.
- To start over, stop the emulators (Ctrl+C), start them again and re-run the seed.
- Language: the language menu (he / ar / en). Hebrew and Arabic are RTL; English is LTR.
- Theme: the ☀️/🌙/🌗 button. Dark mode is supported, including the route numbers and the assistant buttons.

Location: allow location in the browser, or set it in DevTools → Sensors to `32.08, 34.78` (the demo orders are around this point).

## 1. Geohash Feed (#34)

1. Sign in as `courier1@demo.test` → **Available**.
2. Tap **📍 Use my location**, then the radius chips **5 / 15 / 50 km / All**.
3. Expected:
   - D1–D4 are within 15 km.
   - D5 (about 37 km away) appears only with 50 km or All.
   - Small location changes do not reload the list. Only a radius change, or leaving the covered area, does.
4. Open orders show an approximate area only. Exact addresses are hidden until acceptance (privacy v2).

## 2. Smart Feed (#35)

1. Same screen: the mode chips **Nearest / Smart / Price**.
2. Expected:
   - **Price** puts D5 (₪70) first.
   - **Smart** shows explainable badges (₪/km, Urgent) and a weights hint.
   - The chosen mode is remembered after a reload.
   - Switching modes starts no new Firestore listener; it re-ranks the loaded data only.

## 3. Order Assistant (#37, phase 1, in the browser, no AI API)

1. Sign in as `sender1@demo.test` → **Create**.
2. Paste a synthetic message into the assistant box, for example:
   `איסוף מרחוב הדוגמה 5 תל אביב, משלוח לרחוב הניסיון 12 רמת גן, 35 ש"ח, בשעה 18:30, טלפון 050-0000000`
3. Tap **Extract details**. Expected:
   - The fields are filled and highlighted for review.
   - Ambiguous values are shown, not guessed.
   - The text is not stored or sent anywhere: no network request is made on extraction.
4. Tap **Fill empty fields**. Every address filled from the message gets a checkbox, **«تأكدت من صحة العنوان»** / "I checked this address". **📢 Send to all couriers** is refused until each box is ticked. Editing the address by hand removes the box.
5. A field that already holds a value is never overwritten by "fill". Only the per-field **Replace** button changes it, and that address then needs confirmation too.
6. Natural Arabic phrasing works, e.g. `من شارع الجليل 12 حيفا لشارع هرتسل 5 تل ابيب، التوصيل 30 شيكل`, and so do labels like `الاستلام: … / التسليم: …`.
7. **Still a release gate:** an independent, team-authored test set (`docs/ORDER-ASSISTANT.md`). Do not present the accuracy figures as production accuracy.

## 4. Existing single-order workflow + Live Tracking (#36 + security fix)

1. `courier1@demo.test` → **Available** → accept **D1**. The order moves to **My deliveries**, and the route card stays hidden (one order).
2. Tap **📦 Picked up**.
3. In another browser profile, or a private window, sign in as `sender1@demo.test` → **My orders** → D1:
   - **📍 Where's my courier?** shows the courier on the map, because a single verified order is allowed.
   - **Customer tracking link → Create link (6 hours)** creates a public link. Open it in a third window (`track.html`): it shows the status and an approximate position, with no addresses or names.
4. Courier: **Request delivery completion**. Sender: **Confirm delivery** → dialog → OK. The order becomes Delivered, and the tracking link shows "ended".
   Note: after a link is created or renewed, the first position can take up to about 2.5 minutes to appear. The courier's device re-reads the link at most every 120 s and shares a position at most every 30 s. This is by design, to save reads.
5. Privacy check: as `courier1`, accept **D2** while D1 is still active (repeat steps 1–2 before confirming). With 2 active orders:
   - the public position stops;
   - no new private position is written.

## 5. Multi-Delivery (M2–M3)

1. Sign in as `courier2@demo.test` → **My deliveries**: R1 (taken) and R2 (picked).
2. The **route card** shows only accepted orders, in a valid order:
   - pickup before drop-off;
   - R2 is already picked, so its drop-off can come first.
   Each stop has a navigation link, built from the private exact location of that party's order only.
3. The first leg starts at your position only if it is valid, recent (≤ 10 min) and precise (accuracy ≤ 2 km). Otherwise the card says «موقعك قديم أو غير دقيق» / "unknown" and the estimate starts at the first stop. There is no distance limit. **Set the emulator location first** (Sensors → 32.08, 34.78): a desktop's real or network position can be far from the synthetic orders. That is what produced the 4029 km first leg in the manual demo.
4. Estimated times and distances are labelled **estimates** (straight line × road factor, 25 km/h, 4 min per stop). They are experimental. The public `km` and `fairPrice` still use the unchanged 1.3 coefficient.
5. Use **Up/Down** to reorder manually: invalid orders are refused. **Use suggested order** returns to the automatic order.
6. Capacity: as `courier2`, accept D3 (third order) → accepted. A fourth acceptance (D5, radius All) is refused with "You already have 3 active deliveries". D4 is "direct delivery only": it cannot be accepted while carrying other orders. The rules refuse it; the app currently shows the generic "already taken" message (known UX gap, no dedicated text yet).
7. There is no suggestion, compatibility score or bulk acceptance for open orders, by design (M3 decision).

## 6. Migration and switch (operator view, emulator)

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node tools/migrate-loads.mjs                 # dry run
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node tools/migrate-loads.mjs --strict on     # pre-pass, switch, final pass
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node tools/migrate-loads.mjs --strict off    # rollback
```

- This needs `npm ci --prefix functions` (for `firebase-admin`).
- The output shows counts and shortened ids only.
- Exit codes: 0 ok · 3 refused · 4 not verified or over the cap.

## 7. Automated checks (same as the final report)

```bash
npm test
npm run test:rules
npm run test:tracking-rules
```
