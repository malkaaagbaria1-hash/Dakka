# Dakka · App Store and Google Play submission pack

Nothing here is submitted automatically. Submission for review and public release happen **only after the owner's final approval**.
Evidence checked on 20 December 2026. App Store Connect processed iOS 1.0 (10) as VALID and IN_BETA_TESTING. Android 1.0.13 (13) is verified locally. Both stores still require device checks and review of the proposed disclosures.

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
| Copyright | `© [year] [operating entity name]` (fill in after the company details are final) |
| Age rating | Recheck both questionnaires with the owner, including public merchant menus and private order chat. |
| Target audience (Play) | 18+ (business and courier users) |

## 2. Description

**Promotional text (iOS, ≤170)**
HE: דקה מחברת מסעדות, חברות שליחויות ושליחים עצמאיים: שיבוץ אוטומטי, מעקב חי, הוכחת מסירה וחשבונות במקום אחד.
EN: Dakka connects restaurants, delivery companies and independent couriers: automatic dispatch, live tracking, proof of delivery and settlements in one place.

**Description, Hebrew**
דקה היא פלטפורמה לניהול משלוחים עבור מסעדות ועסקים, חברות שליחויות ושליחים עצמאיים.

לחברות שליחויות:
• שיבוץ ידני או אוטומטי לפי זמינות השליחים
• משמרות, אזורי שירות, מצבי עומס, תבניות שכר ודוחות התחשבנות
• כללי תפעול: זמן תגובה לשליח, חסימת דחייה, רדיוס מסירה וצילום מסירה חובה
• מפת שיבוץ ומעקב אחר שליחים שמשתפים מיקום במשמרת

למסעדות ועסקים:
• קבלת הצעת מחיר לפני אישור המשלוח
• ניהול סניפים והרשאות לקופאים ואפשרות להשהות קבלת הזמנות
• תפריט דיגיטלי עם תוספות, איסוף עצמי, משלוח ללקוח וקיוסק
• צ'אט עם השליח וקישור למעקב אחר המשלוח עבור הלקוח

לשליחים:
• משמרות וזמינות, התראות על משלוחים חדשים
• תצוגת מסלול ב‑Apple Maps ב‑iPhone עם חיבור לאינטרנט
• ניווט ב-Apple Maps, Google Maps ו-Waze
• מסירה עם קוד ללקוח וצילום הוכחה
• היסטוריית משלוחים, רווחים והתחשבנויות

שוק דקה הפתוח מחבר מסעדות עצמאיות לשליחים עצמאיים ולחברות שליחויות.
המיקום נשלח רק בזמן משמרת פעילה. ניתן למחוק את החשבון מתוך האפליקציה.

**Description, English**
Dakka is a delivery management platform for restaurants and businesses, delivery companies and independent couriers.

For delivery companies:
• Assign deliveries manually or automatically based on courier availability
• Shifts, service zones, workload modes, pay templates and settlement reports
• Operating rules: reply window, decline lock, drop-off radius and required delivery photo
• View couriers who share their location during a shift

For restaurants and businesses:
• Check the delivery quote before confirming an order
• Branches, cashiers and permissions, the option to pause new orders
• Digital menu with extras, pickup, customer delivery and kiosk mode
• Chat with the courier and share a delivery tracking link with the customer

For couriers:
• Shifts and availability, alerts for new jobs
• Preview a route in Apple Maps on iPhone with an internet connection
• Navigation with Apple Maps, Google Maps and Waze
• Delivery with a customer code and a proof photo
• Delivery history, earnings and settlements

The Dakka open market connects independent restaurants with independent couriers and delivery companies.
Location is shared only during an active shift. You can delete your account inside the app.

**Keywords (iOS, ≤100 UTF-8 bytes per locale)**
HE: `משלוחים,שליחים,שיבוץ,מעקב,מסעדות,שליח,הזמנות,מסירה`
EN: `delivery,courier,dispatch,tracking,restaurant,fleet,driver,orders,last mile`

**What's new (1.0)**: First release.

## 3. Screenshot targets and draft assets

The Hebrew native route candidates are in `Dakka-Final/Screens/iOS-Store-Candidates/HE`. Both 1206 × 2622 and 1320 × 2868 captures show the same 1.4 km Apple Maps route on simulated iPhones. Keep the original resolution and Apple attribution. Capture the remaining product screens with synthetic orders before submission. Keep the older 1398 × 2034 captures for QA and exclude marketing frames that show outdated maps.

| Store | Files | Size |
|---|---|---|
| App Store, iPhone 6.9" (main slot) | `AppStore-iPhone-6.9\appstore-6.9in-1…6-*.png` (six draft Hebrew marketing frames) | 1320 × 2868 |
| App Store, iPhone 6.7" (optional) | `AppStore-iPhone-6.7\…` | 1290 × 2796 |
| Google Play phone | `android-1-courier.png` … `android-4-menu.png` | 1080 × 1920 |
| Play feature graphic | `play-feature-1024x500.png` | 1024 × 500 |
| Play icon | `play-icon-512.png` | 512 × 512 |
| App Store icon | inside the build (1024 × 1024, no transparency) | — |

The app is iPhone-only (`TARGETED_DEVICE_FAMILY=1`), so no iPad screenshots are needed.

## 4. App Review information (App Store Connect → App Information → App Review)

- Retest the dedicated review accounts in the approved distribution environment. Provide access only through the store review form. Keep credentials out of documentation and logs.
- Verify the isolated review company contains synthetic completed orders and a published menu. Check login, permissions, delivery, deletion and account reset before inviting reviewers.
- Confirm the support contact, export answers and sign-in options against the actual release build.

## 5. Apple requirements status

| Requirement | Status |
|---|---|
| Apple Distribution and App Store profile | Passed signing, profile and production APNs entitlement checks for build 10. Device delivery remains unverified. |
| iOS SDK and Xcode version | Signed IPA reports iphoneos27.2, Xcode 27.2 (27B52), deployment target iOS 15.0 and iPhone family 1. |
| Privacy manifest (`PrivacyInfo.xcprivacy`) | Done |
| Permission texts: location (when in use + always), camera, photos | Done (Hebrew + English) |
| In-app account deletion | Done (password required, see features test) |
| Privacy nutrition label | Draft under review. Confirm final App Store Connect answers. |
| Demo accounts for review | Revalidate before submission. |
| Guideline 4.2 (minimum functionality) | Risk: the app loads the Dakka web app. Mitigation: native background location, push and camera. If Apple asks, we answer with the reviewer notes above |
| Legal pages final (not draft) | Awaiting legal review and operator details. Keep the draft banner until approved. |

## 6. Google Play requirements status

| Requirement | Status |
|---|---|
| Developer account | Check existing owner access and Play Console status. No purchases authorized. |
| Testing eligibility | Confirm the requirements shown for the actual Play Console account before requesting production access. |
| Signed AAB | Version 1.0.13, code 13. Bundletool validated the AAB, minimum API 23 and target 36. The APK and 514 signed AAB entries share one certificate. Confirm unused version code and Play upload certificate before any upload. |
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
4. Owner confirmed receipt at support@dakka.co.il. Verify reply delivery and resolve the separate info mailbox issue.
5. Owner's explicit approval to submit to Apple review and to publish on Google Play.
