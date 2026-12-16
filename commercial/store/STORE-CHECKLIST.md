# דקה — מה נדרש לפרסום ולתפעול מסחרי

מסמך זה מפרט בדיוק אילו חשבונות ומפתחות חסרים. אף אחד מהם לא נרכש ולא הוגדר — הכל ממתין להחלטה שלך.
אין לשים מפתחות פרטיים (p8, סיסמאות, secret keys) בקוד הדפדפן.

## 1. חשבונות שעולים כסף (בעלים: אתה)

| מה | למה | עלות ידועה |
|---|---|---|
| Apple Developer Program | App Store + טוקן MapKit JS למפות Apple | ‎$99 לשנה |
| Google Play Console | פרסום אפליקציית Android | ‎$25 חד-פעמי |
| ספק סליקה ישראלי (למשל Tranzila / Meshulam / Cardcom / PayPlus) | תשלום בכרטיס/Bit + חשבוניות | לפי הסכם |
| מערכת חשבוניות (למשל Green Invoice / iCount) אם הסליקה לא כוללת | חשבונית מס/קבלה חוקית | לפי מסלול |

## 2. מפתחות שצריך להפיק אחרי פתיחת החשבונות

| מפתח | איפה מכניסים | הערה |
|---|---|---|
| MapKit JS token (ציבורי, מוגבל לדומיין) | `operations/apple-config.js` → `window.dakkaAppleToken` | ראו `APPLE.md`. הקוד כבר מוכן. |
| APNs Auth Key (.p8) | Firebase Console → Cloud Messaging | לשרת בלבד |
| Firebase Cloud Messaging | פרויקט Firebase **חדש** לייצור | לא לגעת בפרויקט הקיים |
| מפתחות סליקה (terminal + API) | Cloud Functions / שרת בלבד | לעולם לא בדפדפן |
| API של ספק הקופה (POS) | שרת בלבד | צריך תיעוד מהספק |

## 3. מה כבר מוכן בתיקייה הזו

- אייקונים: `store/icons/app-store-1024.png`, `store/icons/google-play-512.png`, `store/icons/android-adaptive-foreground-432.png`, ובאפליקציה `icon-192/512`, `icon-maskable-512`, `apple-touch-icon`. ליצירה מחדש: `node local/make-icons.cjs`.
- מדיניות פרטיות (טיוטה לבדיקת עו״ד): `operations/privacy.html` → זמין ב-`/privacy.html`.
- תצורת Capacitor לעטיפת האפליקציה ל-iOS/Android: `store/capacitor.config.json`.
- אפליקציית Web ניתנת להתקנה (PWA) — manifest + service worker.
- אפליקציית iOS נייטיב למפה: `ios-map/` (SwiftUI, MapKit).

## 4. שלבי בניית האפליקציות (אחרי פתיחת החשבונות)

```bash
npm i -D @capacitor/cli @capacitor/core @capacitor/ios @capacitor/android
npx cap init --web-dir operations
npx cap add android
npx cap add ios
```
- Android: פותחים ב-Android Studio → Build → Generate Signed Bundle (AAB) → מעלים ל-Play Console.
- iOS: דורש Mac עם Xcode → Archive → העלאה ל-App Store Connect.
- הרשאות לכתוב בחנות: מיקום ברקע (לשליח במשמרת בלבד), התראות. Apple ו-Google דורשות הסבר כתוב לשימוש במיקום ברקע.

## 5. דרישות תוכן בחנויות
- צילומי מסך: iPhone 6.7" + 6.5", iPad (אם נתמך), טלפון Android.
- תיאור קצר וארוך בעברית ובאנגלית, קטגוריה: Business / Food & Drink.
- חשבון הדגמה לבודקי Apple/Google (שם משתמש וסיסמה).
- כתובת מדיניות פרטיות ציבורית (HTTPS) ופרטי תמיכה.
- טופס Data Safety (Google) ו-App Privacy (Apple) — תואם ל-`privacy.html`.

## 6. מה לא נגעתי בו
- GitHub המקורי, Firebase המקורי ו-dakka-app.web.app — לא שונו.
- לא נרכש אף שירות.
