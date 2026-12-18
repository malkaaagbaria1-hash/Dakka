# דקה — אפליקציות iOS ו-Android

האפליקציות טוענות את השרת שמוגדר ב-`capacitor.config.json` (`server.url`, ברירת מחדל `https://dakka.co.il`). לשנות לכתובת הדומיין האמיתית ואז להריץ `npx cap sync`.

**מה כבר בפנים:**
- תוסף `ShiftLocation` (Swift ו-Java): מיקום ברקע בזמן משמרת בלבד, עם טוקן שמוגבל למשמרת.
- התראות Push דרך `@capacitor/push-notifications`.
- אייקונים ומסכי פתיחה בזהות החדשה.
- הסברי הרשאות בעברית ובאנגלית.
- מזהה האפליקציה: `app.dakka.delivery`.

## iOS דרך Codemagic ממחשב Windows

בקובץ codemagic.yaml של הגרסה המסחרית מוגדרים ארבעה תהליכים ידניים. מתחילים בבדיקת הסימולטור. לחתימה נדרש חשבון Apple פעיל, פרופיל הפצה ותעודה תואמת בהגדרות Codemagic. יש לבדוק תחילה את הארכיון החתום ללא העלאה לחנות. אין לשמור מפתחות במאגר.

תהליך הסימולטור יוצר עותק זמני של קבצי iOS ומפנה אותו רק לשרת הבדיקות. לבדיקת פתיחה וצילום מסך במכונת הבנייה אפשר להגדיר ידנית `DAKKA_SIMULATOR_SMOKE=1`. נדרש סימולטור iPhone 16 Pro. צילום מסך לבדו אינו מוכיח שהכניסה או המעקב עובדים. אין להפעיל תהליך בתשלום ללא אישור.

Before any manual cloud build, confirm that the selected source contains `mobile/ios-simulator.cjs`, the current `mobile/codemagic.sh` and the matching root YAML. The simulator copy uses isolated staging, including its offline retry page. The optional smoke run boots a new simulator and captures `Dakka-staging-launch.png`. Check the screenshot for the actual sign-in screen. A failed screenshot check or missing simulator runtime requires investigation. Distribution builds use the production URL and must not be used for unattended staging tests.

## בנייה מקומית חלופית ב־Mac
1. `cd mobile && npm install && npx cap sync ios && npx cap open ios`
2. ב-Xcode: Signing & Capabilities ← בוחרים את הצוות ← מוסיפים **Push Notifications** ו-**Background Modes** (Location updates, Remote notifications). קובץ `App.entitlements` כבר קיים.
3. Product ← Archive ← Distribute ← App Store Connect ← TestFlight.

## Android (דורש Android Studio + JDK 21)
1. `cd mobile && npm install && npx cap sync android && npx cap open android`
2. להתראות יש להשתמש בפרויקט Firebase הנפרד הקיים ובקובץ המקומי `mobile/android/app/google-services.json`. מפתח השליחה נשאר רק בשרת.
3. Build ← Generate Signed Bundle (AAB) ← מעלים ל-Play Console (Internal testing).

**מצב הבדיקות:** גרסת Android נבנתה ונחתמה ונבדקו כללי אימות בקשות המיקום. בוצעו בדיקות תצורה ל־iOS בלבד. בדיקות קבלה במכשירים אמיתיים, לרבות מיקום והתראות, עדיין נדרשות.

## iOS — signing and real push notifications (updated 2026-12-16)
- App ID **app.dakka.delivery** is registered with Push Notifications. Team **T7FDJT5J7H** is set in the Xcode project (Automatic signing), so Xcode creates the certificates and profiles itself.
- APNs check from the server: Apple accepts the key and the topic in production and sandbox (`BadDeviceToken` for a fake token = correct; the old `TopicDisallowed` is gone).
- `App.entitlements` contains `aps-environment=development`. When you Archive for TestFlight/App Store, Xcode switches it to production automatically. The server tries production first and falls back to sandbox.
- On a Mac: `npm i && npx cap sync ios` → open `ios/App/App.xcworkspace` → Signing & Capabilities: Team "T7FDJT5J7H", and confirm Push Notifications + Background Modes (Location, Remote notifications) → Run on an iPhone → sign in as a courier → allow notifications → the device is registered and notifications arrive.
- The app loads `https://dakka.co.il`, so DNS must be live first (see deploy/README).

## TestFlight and iOS simulator

The RC20 commercial workflow starts the simulator smoke run by default. The isolated simulator branch has only this job. Check the project balance before each run. Choose `ios-signing-check` on the commercial branch once matching App Store signing assets exist in Codemagic. It creates a private verification IPA with build number 1 and has no publishing step. Never use that artifact for submission. The profile verifier checks the team and app ID, distribution type, expiry, debugging and push entitlements. A real signed job is required to verify the runner, signing and export. Run `node tests/ios-profile.cjs` for synthetic fixtures only.

For the reviewed Codemagic workflows, start only the unsigned simulator check until the owner approves distribution. The manual internal TestFlight workflow sets `DAKKA_APPROVED_CHANNEL=testflight` itself and uploads the verified IPA. Select the processed build in App Store Connect for internal testers. The separate review workflow requires an explicit per-run `DAKKA_APPROVED_CHANNEL=app-store` after approval for submission. Do not save this as a shared variable. Check the next unused build number, the exact source revision and the free-minute balance before starting. No cloud build or upload is confirmed by the local preflight.

The manual GitHub simulator job runs without signing credentials in the original repository under commercial/mobile. Never store signing keys in GitHub, including Actions secrets. For signing on a trusted Mac, use Xcode with the Apple account signed in locally. In a fresh checkout set capacitor.config.json to an approved live origin, run npm ci and npx cap sync ios, then bash build-ios.sh BUILD_NUMBER. The archive stays on the Mac. The optional --upload-internal flag is for a separately approved TestFlight upload only. Check the build number against App Store Connect first.

## Android: signed APK + AAB (built on Windows) — 2026-12-16
- Build: `bash mobile/build-android.sh <server> <versionCode> [versionName] [outDir]`, e.g. `bash mobile/build-android.sh https://188-191-147-129.sslip.io 2 1.0.2`.
- Needs JDK 21 and Android SDK 36. Set ANDROID_HOME to the actual SDK location.
- **Signing key (upload key):** `local/secrets/android/dakka-upload.jks` with `keystore.properties`. Not in Git or the ZIP. **Back up both files somewhere safe** (USB drive or password manager). Losing them means asking Google to reset the upload key.
- Output: `Desktop\Dakka-Android\Dakka-<version>-<server>.apk` (install directly) and `.aab` (Google Play).
- Version 1.0.12 (code 12) uses https://dakka.co.il. Increment the code for subsequent uploads. Run node preflight.cjs from mobile. Set DAKKA_REQUIRE_FCM=1 for push-enabled builds. The FCM client passed configuration checks. Real-device delivery remains unverified.
- Google Play: create the app, use Play App Signing, upload the AAB to **Internal testing**, fill in Data safety from `mobile/STORE-PRIVACY.md`, and add the background-location declaration and video.
