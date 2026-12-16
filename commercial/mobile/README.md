# דקה — אפליקציות iOS ו-Android

האפליקציות טוענות את השרת שמוגדר ב-`capacitor.config.json` (`server.url`, ברירת מחדל `https://dakka.co.il`). לשנות לכתובת הדומיין האמיתית ואז להריץ `npx cap sync`.

**מה כבר בפנים:**
- תוסף `ShiftLocation` (Swift ו-Java): מיקום ברקע בזמן משמרת בלבד, עם טוקן שמוגבל למשמרת.
- התראות Push דרך `@capacitor/push-notifications`.
- אייקונים ומסכי פתיחה בזהות החדשה.
- הסברי הרשאות בעברית ובאנגלית.
- מזהה האפליקציה: `app.dakka.delivery`.

## iOS (דורש Mac עם Xcode 16 ומעלה + Apple Developer פעיל)
1. `cd mobile && npm install && npx cap sync ios && npx cap open ios`
2. ב-Xcode: Signing & Capabilities ← בוחרים את הצוות ← מוסיפים **Push Notifications** ו-**Background Modes** (Location updates, Remote notifications). קובץ `App.entitlements` כבר קיים.
3. Product ← Archive ← Distribute ← App Store Connect ← TestFlight.

## Android (דורש Android Studio + JDK 21)
1. `cd mobile && npm install && npx cap sync android && npx cap open android`
2. להתראות: יוצרים פרויקט Firebase **חדש** לייצור (לא `rido-d38ec`) ← מוסיפים אפליקציית Android `app.dakka.delivery` ← מורידים את `google-services.json` ל-`mobile/android/app/`. ל-Service Account של FCM יש לשים קובץ ב-`local/secrets/fcm-service-account.json` בשרת.
3. Build ← Generate Signed Bundle (AAB) ← מעלים ל-Play Console (Internal testing).

**מצב הבדיקות:** קוד ה-Swift וה-Java לא קומפל על המחשב הזה (אין Mac ואין Android SDK). צד השרת של התוספים נבדק אוטומטית: טוקן ה-GPS, ההרשאות, APNs ו-FCM.

## iOS — signing and real push notifications (updated 2026-12-16)
- App ID **app.dakka.delivery** is registered with Push Notifications. Team **T7FDJT5J7H** is set in the Xcode project (Automatic signing), so Xcode creates the certificates and profiles itself.
- APNs check from the server: Apple accepts the key and the topic in production and sandbox (`BadDeviceToken` for a fake token = correct; the old `TopicDisallowed` is gone).
- `App.entitlements` contains `aps-environment=development`. When you Archive for TestFlight/App Store, Xcode switches it to production automatically. The server tries production first and falls back to sandbox.
- On a Mac: `npm i && npx cap sync ios` → open `ios/App/App.xcworkspace` → Signing & Capabilities: Team "T7FDJT5J7H", and confirm Push Notifications + Background Modes (Location, Remote notifications) → Run on an iPhone → sign in as a courier → allow notifications → the device is registered and notifications arrive.
- The app loads `https://dakka.co.il`, so DNS must be live first (see deploy/README).

## TestFlight and iOS simulator

The manual GitHub simulator job runs without signing credentials in the original repository under commercial/mobile. Never store signing keys in GitHub, including Actions secrets. For signing on a trusted Mac, use Xcode with the Apple account signed in locally. In a fresh checkout set capacitor.config.json to an approved live origin, run npm ci and npx cap sync ios, then bash build-ios.sh BUILD_NUMBER. The archive stays on the Mac. The optional --upload-internal flag is for a separately approved TestFlight upload only. Check the build number against App Store Connect first.

## Android: signed APK + AAB (built on Windows) — 2026-12-16
- Build: `bash mobile/build-android.sh <server> <versionCode> [versionName] [outDir]`, e.g. `bash mobile/build-android.sh https://188-191-147-129.sslip.io 2 1.0.2`.
- Needs JDK 21 (installed) and the Android SDK at `%LOCALAPPDATA%\Android\Sdk` (installed).
- **Signing key (upload key):** `local/secrets/android/dakka-upload.jks` with `keystore.properties`. Not in Git or the ZIP. **Back up both files somewhere safe** (USB drive or password manager). Losing them means asking Google to reset the upload key.
- Output: `Desktop\Dakka-Android\Dakka-<version>-<server>.apk` (install directly) and `.aab` (Google Play).
- Version 1.0.2 points to the temporary server. When dakka.co.il is live, rebuild with `https://dakka.co.il` and versionCode 3.
- Android push needs FCM: a new Firebase project (free, **not** rido-d38ec) → `google-services.json` into `mobile/android/app/` plus a service-account JSON on the server. Until then the notification button is hidden on Android, and live updates work while the app is open.
- Google Play: create the app, use Play App Signing, upload the AAB to **Internal testing**, fill in Data safety from `mobile/STORE-PRIVACY.md`, and add the background-location declaration and video.
