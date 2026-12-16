# Dakka · App Store and Google Play submission pack

Nothing here is submitted automatically. Submission for review and public release happen **only after the owner's final approval**.
Images: `Desktop\Dakka-Store\` (generated from the real app, sample demo data). Privacy answers: `STORE-PRIVACY.md`. Lawyer checklist: `../LEGAL-REVIEW.md`.

## 1. Identity

| Field | Value |
|---|---|
| App name (≤30) | `Dakka · דקה` |
| Subtitle (iOS, ≤30) | HE `משלוחים חכמים ומעקב חי` · EN `Smart delivery dispatch` |
| Bundle / package | `app.dakka.delivery` |
| Primary language | Hebrew; English localization |
| Category | Business (secondary: Productivity) · Play: Business |
| Price | Free (no in-app purchases) |
| Support URL | https://dakka.co.il/help.html |
| Marketing URL | https://dakka.co.il |
| Privacy policy URL | https://dakka.co.il/privacy.html |
| Account deletion URL (Play) | https://dakka.co.il/account-deletion.html (also inside the app: Account deletion panel) |
| Copyright | `© 2027 [operating entity name]` (fill in after the company details are final) |
| Age rating | Apple 4+ · Play: Everyone (questionnaire: no violence, gambling or user-generated public content; chat is private between order parties) |
| Target audience (Play) | 18+ (business and courier users) |

## 2. Description

**Promotional text (iOS, ≤170)**
HE: דקה מחברת מסעדות, חברות שליחויות ושליחים עצמאיים: שיבוץ אוטומטי, מעקב חי, הוכחת מסירה וחשבונות במקום אחד.
EN: Dakka connects restaurants, delivery companies and independent couriers: automatic dispatch, live tracking, proof of delivery and settlements in one place.

**Description, Hebrew**
דקה היא פלטפורמה לניהול משלוחים עבור מסעדות ועסקים, חברות שליחויות ושליחים עצמאיים.

לחברות שליחויות:
• שיבוץ אוטומטי או ידני לשליח הקרוב והזמין, עד 4 משלוחים במקביל עם מסלול אופטימלי
• משמרות, אזורי שירות, מצבי עומס, תבניות שכר ודוחות התחשבנות
• כללי תפעול: זמן תגובה לשליח, חסימת דחייה, רדיוס מסירה וצילום מסירה חובה
• מפת שיבוץ חיה ומעקב אחר כל שליח

למסעדות ועסקים:
• הזמנת משלוח בשניות עם מחיר לפי מרחק נסיעה אמיתי
• סניפים, קופאים והרשאות, חיבור לקופה (POS) והשהיית קבלת הזמנות
• תפריט דיגיטלי עם תוספות, איסוף עצמי, משלוח ללקוח וקיוסק
• צ'אט עם השליח ומעקב חי ללקוח, בלי לחשוף פרטים אישיים

לשליחים:
• משמרות וזמינות, התראות על משלוחים חדשים
• ניווט ב-Apple Maps, Google Maps ו-Waze
• מסירה עם קוד ללקוח וצילום הוכחה
• היסטוריית משלוחים, רווחים והתחשבנויות

שוק דקה הפתוח מחבר מסעדות עצמאיות לשליחים עצמאיים ולחברות שליחויות.
המיקום נשלח רק בזמן משמרת פעילה. ניתן למחוק את החשבון מתוך האפליקציה.

**Description, English**
Dakka is a delivery management platform for restaurants and businesses, delivery companies and independent couriers.

For delivery companies:
• Automatic or manual dispatch to the nearest available courier, up to 4 jobs per courier on an optimized route
• Shifts, service zones, workload modes, pay templates and settlement reports
• Operating rules: reply window, decline lock, drop-off radius and required delivery photo
• Live dispatch map of every courier

For restaurants and businesses:
• Order a delivery in seconds, priced by real road distance
• Branches, cashiers and permissions, POS connection and order-intake pause
• Digital menu with extras, pickup, customer delivery and kiosk mode
• Chat with the courier and live customer tracking without exposing personal details

For couriers:
• Shifts and availability, alerts for new jobs
• Navigation with Apple Maps, Google Maps and Waze
• Delivery with a customer code and a proof photo
• Delivery history, earnings and settlements

The Dakka open market connects independent restaurants with independent couriers and delivery companies.
Location is shared only during an active shift. You can delete your account inside the app.

**Keywords (iOS, ≤100)**
HE: `משלוחים,שליחים,שיבוץ,מעקב,מסעדות,שליח,הזמנות,ניהול משלוחים,מסירה,קופה`
EN: `delivery,courier,dispatch,tracking,restaurant,fleet,driver,orders,last mile,POS`

**What's new (1.0)**: First release.

## 3. Screenshots

| Store | Files | Size |
|---|---|---|
| App Store, iPhone 6.9"/6.7" | `ios-1-courier.png` … `ios-4-menu.png` | 1290 × 2796 |
| Google Play phone | `android-1-courier.png` … `android-4-menu.png` | 1080 × 1920 |
| Play feature graphic | `play-feature-1024x500.png` | 1024 × 500 |
| Play icon | `play-icon-512.png` | 512 × 512 |
| App Store icon | inside the build (1024 × 1024, no transparency) | — |

The app is iPhone-only (`TARGETED_DEVICE_FAMILY=1`), so no iPad screenshots are needed.

## 4. App Review information (App Store Connect → App Information → App Review)

- **Sign-in required: Yes.** Paste the three demo accounts from `local\secrets\app-review-accounts.txt` (manager, restaurant, courier). They belong to an isolated demo company ("Dakka Review (demo)") with no access to real customers. Do not paste them anywhere else.
- **Contact**: owner's name, phone and support@dakka.co.il.
- **Notes for the reviewer** (paste as is):

```
Dakka is a B2B delivery-dispatch app for restaurants, delivery companies and couriers in Israel.
Demo accounts (isolated demo company, no real customers):
1) Restaurant: open "Delivery order", choose the branch, enter any destination address, tap "Quote", then "Confirm".
2) Delivery company (manager): the new order appears in the dispatch list; assign it to "Review Courier (demo)".
3) Courier: start a shift ("Start shift"), allow location, then Acknowledge → Arrived → Picked up → enter the 6-digit delivery code shown to the restaurant → Deliver. A delivery photo is optional for this demo company.
Native features: background location is used only while a courier shift is active, to show the courier on the live tracking page and dispatch nearby jobs (UIBackgroundModes: location); push notifications for new jobs; camera for proof-of-delivery photos.
Account deletion: Menu → "Account deletion" (requires the password).
There are no in-app purchases: Dakka sells physical delivery services between businesses (Guideline 3.1.3(e)/3.1.5). Card payments, when enabled, use an Israeli payment provider on its own page.
```

- Export compliance: `ITSAppUsesNonExemptEncryption = false` is already in the build (standard HTTPS only).
- Sign in with Apple is **not required**: the app has no third-party or social login.

## 5. Apple requirements status

| Requirement | Status |
|---|---|
| Signed build with Apple Distribution, App Store profile | Done (GitHub Actions, profile created via the API, certificate revoked after each run) |
| Built with the iOS 26 SDK (Xcode 26) | Done in the workflow |
| Privacy manifest (`PrivacyInfo.xcprivacy`) | Done |
| Permission texts: location (when in use + always), camera, photos | Done (Hebrew + English) |
| In-app account deletion | Done (password required, see features test) |
| Privacy nutrition label | Answers in `STORE-PRIVACY.md`, entered by the owner in App Store Connect |
| Demo accounts for review | Done (`local\secrets\app-review-accounts.txt`) |
| Guideline 4.2 (minimum functionality) | Risk: the app loads the Dakka web app. Mitigation: native background location, push and camera. If Apple asks, we answer with the reviewer notes above |
| Legal pages final (not draft) | **Waiting for the lawyer**. Apple accepts the pages, but the "draft" banner should be removed before public release |

## 6. Google Play requirements status

| Requirement | Status |
|---|---|
| Developer account ($25 one-time) | **Needs the owner's approval and payment** |
| Personal account rule | New personal accounts must run a **closed test with at least 12 testers for 14 days** before production. An organization account needs a D-U-N-S number and skips that rule |
| Signed AAB (`app.dakka.delivery`, target SDK 35) | Done (`Desktop\Dakka-Android`). Rebuild with the next version code before upload |
| Play App Signing | Use the existing upload key (backup: `Desktop\Dakka-Signing-Backup`) |
| Data safety form | Answers in `STORE-PRIVACY.md` |
| Background location declaration | Text below plus a short video of the courier shift (record on a phone during the device test) |
| Foreground service (location) declaration | Same purpose: live tracking during an active shift |
| Notifications permission (Android 13+) | Requested in the app |
| Account deletion URL | https://dakka.co.il/account-deletion.html |
| Content rating, target audience, ads (none), app access (demo accounts) | Answers above |

**Background location declaration (Play Console)**
EN: Dakka is used by delivery couriers. While a courier has an active shift, the app shares the courier's location in the background so the delivery company can dispatch nearby orders and the customer can follow the delivery on the tracking page. Location sharing stops when the shift ends, and couriers can stop it at any time.
HE: דקה משמשת שליחים. בזמן משמרת פעילה האפליקציה משתפת את מיקום השליח ברקע, כדי שחברת השליחויות תשבץ משלוחים קרובים והלקוח יוכל לעקוב אחרי המשלוח. השיתוף נפסק בסיום המשמרת, והשליח יכול לעצור אותו בכל רגע.

## 7. Before pressing "Submit for Review" (owner approval)

1. TestFlight build installed and checked on a real iPhone: login, shift, location in the background, push, camera photo, account deletion.
2. Android APK checked on a real phone with the same list.
3. Company details filled in the legal pages and the draft banner removed after the lawyer's review.
4. support@dakka.co.il receives mail (ImprovMX test).
5. Owner's explicit approval to submit to Apple review and to publish on Google Play.
