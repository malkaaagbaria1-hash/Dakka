# Sequence Diagram – תהליך המשלוח הממומש (main, Firebase Spark)

תרשים זה מתאר את התהליך המרכזי כפי שהוא ממומש בענף `main` (UC-01 במסמך הדרישות). הוא כולל פרסום, קבלה אטומית, איסוף, מעקב, בקשת אישור מסירה ואישור השולח. כל פעולת כתיבה נבדקת בכללי האבטחה של Firestore (`firestore.rules`).

התהליך המתוכנן של מסירה ישירה ותשלום במזומן מתואר ב[תרשים הרצף של מערכת התשלומים](sequence-diagram.md).

```mermaid
sequenceDiagram
    autonumber

    actor S as Sender (שולח)
    participant UI as Dakka PWA
    participant DAL as db.js
    participant DB as Firestore + Security Rules
    actor C as Courier (שליח)
    actor R as Recipient (מקבל)

    Note over S,R: פרסום משלוח

    S->>UI: הזנת איסוף, יעד, זמן, מחיר והערות
    UI->>UI: בדיקת שדות חובה והצגת מחיר מומלץ
    S->>UI: פרסום
    UI->>DAL: add(order, contact)
    DAL->>DB: Batch: orders/{id} ציבורי + private/contact + secret/code
    DB->>DB: Rules: תפקיד שולח, אימייל מאומת, מחיר 1–10,000, סטטוס Open
    DB-->>UI: המשלוח נשמר (Open)

    Note over S,R: הצגה בזמן אמת וקבלה (Observer + Transaction)

    C->>DAL: listen() – onSnapshot(משלוחים פתוחים)
    DB-->>UI: notify – משלוח חדש (ללא כתובת מדויקת וטלפון)
    UI-->>C: הצגת מחיר, זמן ומרחק משוער + התראה כשהאפליקציה פתוחה
    C->>UI: קבלה
    UI->>DAL: take(id)
    DAL->>DB: runTransaction: בדיקה שהסטטוס עדיין Open

    alt המשלוח עדיין פתוח
        DB->>DB: Rules: שליח מאומת, אינו בעל המשלוח, אינו חסום
        DB-->>UI: Taken, השליח משויך
        UI->>DB: קריאת private/contact
        DB->>DB: Rules: רק צדדי המשלוח
        DB-->>UI: כתובות וטלפון
        DB-->>S: notify – השליח שויך
    else משלוח כבר נלקח
        DB-->>UI: Transaction מחזירה false
        UI-->>C: המשלוח אינו זמין עוד
    end

    Note over S,R: איסוף ומעקב

    C->>UI: נאסף
    UI->>DB: status = Picked (רק השליח המשויך)
    DB-->>S: notify – המשלוח נאסף
    opt הרשאת מיקום זמינה
        loop במהלך הנסיעה
            UI->>DB: live/pos (lat, lng)
            DB-->>S: notify – מיקום השליח על המפה
        end
    end

    Note over S,R: השלמת מסירה – בקשת השליח ואישור השולח

    C->>R: מסירת המשלוח
    C->>UI: בקשת אישור מסירה
    UI->>DB: deliveryRequestedAt (רק בסטטוס Picked, פעם אחת)
    DB-->>UI: ממתין לאישור השולח
    DB-->>S: notify – כפתור "אישור מסירה לאחר בדיקה"
    S->>UI: אישור מסירה
    UI-->>S: "האם וידאת שהמשלוח נמסר?"

    alt השולח מאשר
        S->>UI: כן
        UI->>DB: status = Delivered, deliveredAt
        DB->>DB: Rules: רק השולח בעל המשלוח, ורק לאחר בקשת השליח
        DB-->>C: notify – המשלוח הושלם, ההכנסות מתעדכנות
        S->>DB: דירוג השליח (1–5, פעם אחת)
        C->>DB: דירוג השולח (1–5, פעם אחת)
    else השולח אינו מאשר או יש מחלוקת
        S->>UI: ביטול האישור / צ׳אט / דיווח על בעיה
        Note over DB: הסטטוס נשאר Picked
    end
```

## הסבר התרשים

| שלב | מה קורה | איפה נאכף |
|---|---|---|
| פרסום (1–7) | המידע הציבורי והמידע הפרטי נכתבים יחד ב-Batch אחד. המסמך הציבורי אינו כולל כתובות וטלפון | `public/db.js` (`add`), `firestore.rules` (`validOrder`) |
| הצגה (8–10) | השליחים נרשמים כצופים (Observer) ומקבלים עדכון מיידי | `public/db.js` (`listen`) |
| קבלה (11–21) | Transaction מבטיחה שרק שליח אחד משויך. לאחר השיוך בלבד נפתח המידע הפרטי | `public/db.js` (`take`), `firestore.rules` |
| איסוף ומעקב (22–26) | רק השליח המשויך מעדכן Picked וכותב מיקום. המיקום נגיש רק לצדדים בסטטוס Taken או Picked | `firestore.rules` (`live`) |
| השלמה (27–40) | השליח רק מבקש אישור. השולח בעל המשלוח מאשר לאחר שאלת אימות. השליח אינו יכול לסמן Delivered בעצמו | `firestore.rules`, `public/index.html` |

## תרחישים חלופיים

| תרחיש | תגובת המערכת |
|---|---|
| שני שליחים מקבלים את אותו משלוח | רק אחד משויך; השני מקבל הודעה שהמשלוח אינו זמין |
| שליח שאינו משויך מנסה לקרוא פרטים פרטיים | הקריאה נדחית בכללי האבטחה |
| השליח מנסה לסמן Delivered בעצמו | הפעולה נדחית |
| השולח מנסה לאשר לפני בקשת השליח | הפעולה נדחית |
| משתמש חסום מנסה לקבל משלוח או לשלוח הודעה | הפעולה נדחית |
| הרשאת מיקום אינה זמינה | הסטטוס ממשיך להתעדכן, ללא מפה |

## הערת מימוש

בגרסת Spark אין Cloud Functions בסביבת הייצור. לכן כל הבדיקות בצד השרת מתבצעות בכללי האבטחה של Firestore. קוד מסירה בן ארבע ספרות עדיין נוצר בעת הפרסום (תכנון קודם), אך אינו נבדק בתהליך זה.
