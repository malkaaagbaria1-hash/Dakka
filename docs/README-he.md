# Dakka – פלטפורמת משלוחים

> **Dakka** (דקה): כותבים את המשלוח פעם אחת, ותוך דקות יש שליח.
>
> 🌐 **האפליקציה:** https://dakka-app.web.app

**English:** Dakka is a delivery platform that connects senders (restaurants, shops and individuals) with independent couriers. A sender posts a delivery, every courier is alerted instantly, and the first one to accept takes it. Built as a PWA with Firebase (Firestore, Auth, Hosting, Cloud Functions), in Arabic, Hebrew and English.

---

## הרעיון
Dakka מחברת בין **מזמין** (מסעדה, חנות או אדם פרטי) לבין **שליחים עצמאיים**. המזמין מפרסם משלוח, הוא מגיע לכל השליחים, והשליח הראשון שמאשר מקבל אותו. במקום לחפש שליח בקבוצות וואטסאפ, הכול במקום אחד.

## פיצ׳רים

**למזמין**
- יצירת משלוח: כתובת איסוף ומסירה, יום ושעה (משלוח מתוזמן), מחיר, סכום לגבייה והערות.
- מחיר מוצע לפי מרחק, זכירת כתובות וכפתור «הזמן שוב».
- מספר השליחים הזמינים עכשיו.
- שיתוף המשלוח בוואטסאפ עם קישור שפותח אותו ישירות.
- **מעקב חי אחרי השליח על המפה.**
- קוד מסירה סודי בן 4 ספרות; השליח לא יכול לסגור את המשלוח בלעדיו.
- ביטול לפני איסוף, צ׳אט עם השליח, דירוג והעתקת מספר לתשלום ידני ב-Bit.
- התראה בכל שלב: קבלה, איסוף ומסירה.

**לשליח**
- מסך עבודה בסגנון Wolt: מפה, רווחים היום, מזומן שנגבה, רמת ביקוש באזור וכפתור «להתחיל לעבוד».
- משלוחים לפי קרבה, עם צליל ורטט לכל משלוח חדש.
- ניווט ב-Waze או Google Maps, היסטוריית רווחים ודירוג המזמין.

**כללי**
- חשבונות עם אימייל וסיסמה, אימות מייל ושחזור סיסמה.
- ערבית, עברית ואנגלית (בחירת שפה בפתיחה הראשונה).
- מצב יום, לילה ואוטומטי; התקנה למסך הבית (PWA).
- דף תנאי שימוש ופרטיות.
- **ממשק ניהול** (בנפרד): סטטיסטיקות, גרף של 7 ימים, שליחים פעילים, דיווחים וחסימת משתמשים.

## אבטחה (Firestore Security Rules)
- מספרי טלפון וקוד המסירה שמורים במסמכים נפרדים שרק הצדדים במשלוח רואים.
- קבלת משלוח מתבצעת ב-Transaction, כך ששני שליחים לא יכולים לקחת אותו משלוח.
- אי אפשר לסגור משלוח בלי קוד מסירה נכון (נבדק בשרת).
- דירוג פעם אחת בלבד, מוגן מפני זיוף.
- משתמש חסום לא יכול לפרסם, לקבל משלוחים או לשלוח הודעות.
- ממשק הניהול נעול לחשבון Google אחד.

## טכנולוגיות
- **Frontend:** HTML + JavaScript (קובץ אחד, ללא framework), PWA.
- **Backend:** Firebase: Firestore (realtime), Authentication, Hosting, Cloud Functions (התראות).
- **מפות:** Leaflet + OpenStreetMap; המרת כתובות דרך Nominatim.
- **מובייל:** מוכן להמרה ל-Android / iOS עם Capacitor.

## מבנה הפרויקט
```
public/
  index.html                האפליקציה (ממשק, לוגיקה ותרגומים)
  db.js                     כל התקשורת עם Firebase
  terms.html                תנאי שימוש ופרטיות
  firebase-config.js        הגדרות הפרויקט
  firebase-messaging-sw.js  קבלת התראות ברקע
  manifest.json, icon-*     התקנה לטלפון
functions/index.js          שליחת התראות (דורש תוכנית Blaze)
firestore.rules             כללי אבטחה
firebase.json               הגדרות פריסה
```

## הרצה ופריסה
```bash
npm install -g firebase-tools
firebase login
firebase deploy --only hosting,firestore,functions --project rido-d38ec
```
להרצה מקומית: ראו `UPGRADE.md` (Firebase Emulators).

## בפיתוח
- התראות כשהאפליקציה סגורה ואימות ב-SMS (דורש Blaze).
- תשלום בכרטיס אשראי באפליקציה.
- פרסום ב-Google Play וב-App Store.
- דומיין ייעודי.

---
פיתוח: מוחמד פדוס · Muhammad Fadous

## Security upgrade
See `UPGRADE.md` for migration, tests and deployment prerequisites.
