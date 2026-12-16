# Dakka maps audit · 16/12/2026

Scope: the commercial version on dakka.co.il (production) and the iOS/Android apps.
Live tests used only the isolated App Review demo company on production, or the staging server. No real customer data was touched.

## Provider

**Apple Maps, real (not simulated).**
- Server side uses the Apple Maps Server API, signed with the Dakka Maps key on the server: token, geocode, and road directions.
- Browser and app use MapKit JS 6. The token is created by the server per site origin.
- The private key never reaches the browser or the repository.

## Results

| # | Function | How it works | Test | Result |
|---|---|---|---|---|
| 1 | Real Apple Maps | Maps Server API plus MapKit JS | Live token from the production server (1.7 s); maps drawn in Chrome with the real key | ✅ Passed |
| 2 | Address search in Israel | Server: `geocode` with `limitToCountries=IL`. App: MapKit Search limited to Israel | 6 real addresses in Hebrew and English (Ra'anana, Tel Aviv, Rishon LeZion, Jerusalem, Haifa) found with full Hebrew address; a nonsense address returns "not found" | ✅ Passed |
| 3 | Road distance, not straight line | Each quote calls Apple Directions and stores `distanceSource:"road"` | Ra'anana→Kfar Saba: 5.5 km by road vs 3.5 km straight. Ra'anana→Tel Aviv: 21.9 vs 15.1. Ra'anana→Jerusalem: 75.3 vs 54.6 | ✅ Passed |
| 4 | Delivery time (ETA) | Kitchen prep time + Apple driving time (×1.6 for bicycle) + workload-mode minutes | 13 / 23 / 47 min for 0.6 / 5.5 / 21.9 km | ✅ Passed |
| 5 | Price by distance | Base + rate per road km + zone surcharge + workload surcharge (all set by the contractor and admin) | ₪19.56 / ₪31.69 / ₪72.68 for the same three trips | ✅ Passed |
| 6 | Route on the map | **Fixed today.** Contractor and order cards showed an illustration; now a live Apple map with the real road route (MapKit Directions) | Chrome on staging: contractor and restaurant maps show 3 markers and a 111-point road route Ra'anana→Kfar Saba | ✅ Passed (see screenshots) |
| 7 | Courier GPS | Web: browser geolocation. App: native location plugin (iOS CoreLocation / Android foreground service) | GPS update from the courier account accepted by the server; old or out-of-order positions are refused (`Stale location`) | ✅ Server passed · 📱 Device test needed |
| 8 | Live courier position for the contractor | Long-poll sync; the contractor map moves the courier marker without reloading | Position reached the contractor screen in 21–30 ms; in Chrome the marker moved on the same map (1 map, no reload) | ✅ Passed |
| 9 | Sync across all devices | Same change hub for contractor, restaurant, courier and customer tracking page | Contractor, order card and customer tracking page all showed each of the 3 new positions | ✅ Passed |
| 10 | Navigation for the courier | Buttons: Apple Maps, Google Maps, Waze, to the pickup before collection and to the drop-off after | Links built with the right destination. In the iOS app they open the installed navigation app | ✅ Links · 📱 Open on a phone |
| 11 | Location permissions | iOS: "When in use" + "Always" texts (HE/EN), background mode `location`. Android: fine/coarse/background location, location foreground service, notifications | Checked in the build files (Info.plist, AndroidManifest) | ✅ Configured · 📱 Approve on the phone |
| 12 | Background location | iOS `allowsBackgroundLocationUpdates`, no automatic pause, every 25 m, blue indicator. Android foreground service with a notification. Only during an active shift with consent; stops when the shift ends | Code reviewed; can only be proven on a device | 📱 Device test needed |
| 13 | Customer tracking page | Live courier position only (no names, phones, prices or PIN), refreshed every 5 s | Position matched each GPS update; private fields absent | ✅ Passed |
| 14 | Admin account | Admin sees zones, pricing and billing; maps are the same component | Admin screens render without errors (UI check) | ✅ Passed |

## Costs and limits (Apple)

- Apple Maps is **free** with the Apple Developer Program you already pay for. Nothing to buy.
- Daily limits per developer account:
  - **250,000 map views** (MapKit JS);
  - **25,000 service calls** (search, directions, geocode), shared between the server and the browser.
- Going over does not create a charge. Apple may limit the service and asks you to contact them for more.
- Expected use:
  - 1 directions call per price quote, plus 1 geocode per customer delivery order;
  - 1 route drawing per order shown on a screen (cached while the screen is open);
  - 1 map view per screen opening (maps are created only when they scroll into view and are reused on every update).
- 1,000 deliveries a day is about 3,000–4,000 calls, well under 25,000.
- Usage is visible in the Apple Developer account → Maps (dashboard).
- If Apple Directions is ever unreachable, a quote falls back to straight-line distance and is marked `distanceSource:"direct"`, so an order is never blocked.

## Needs a test on your phone (📱)

1. **Courier on iPhone (TestFlight)**:
   - Start shift → allow location "While Using", then "Always".
   - Lock the screen for 5 minutes while moving.
   - The contractor screen should keep showing the courier moving.
2. **Courier on Android** (APK): same test; a "sharing location" notification must stay visible during the shift.
3. Tap **Waze / Google Maps / Apple Maps** on a courier job: the installed navigation app should open with the destination.
4. End the shift: the location indicator should disappear and the contractor stops seeing the courier within 5 minutes.
