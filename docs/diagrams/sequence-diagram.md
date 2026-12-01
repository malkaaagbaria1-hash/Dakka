# Sequence Diagram – Dakka

```mermaid
sequenceDiagram
    autonumber

    actor S as Sender
    participant UI as Dakka Application
    participant DB as Firebase Firestore
    participant CF as Cloud Functions
    actor C as Courier
    actor R as Recipient

    Note over S,R: Delivery creation and publication

    S->>UI: Enter delivery details
    UI->>UI: Validate delivery details
    UI->>DB: Create public delivery document
    UI->>DB: Save private delivery details
    DB-->>UI: Delivery created successfully
    UI-->>S: Show delivery status Open

    Note over S,R: Finding and accepting a delivery

    C->>UI: View available deliveries
    UI->>DB: Request available deliveries
    DB-->>UI: Return public delivery information
    UI-->>C: Display area, distance, price and time

    C->>UI: Accept delivery
    UI->>DB: Run atomic acceptance transaction
    DB->>DB: Check status and courier assignment

    alt Delivery is available
        DB->>DB: Assign courier and set status Taken
        DB-->>UI: Acceptance successful
        UI-->>C: Delivery accepted
        DB-->>UI: Real-time status update
        UI-->>S: Courier assigned

        Note over UI,DB: Planned data privacy improvement

        UI->>DB: Request private delivery details
        DB->>DB: Check authenticated user and assignment
        DB-->>UI: Return authorized private details
        UI-->>C: Display addresses and contact information

    else Delivery already assigned
        DB-->>UI: Reject acceptance
        UI-->>C: Delivery is no longer available
    end

    Note over S,R: Pickup and delivery verification

    opt Courier successfully assigned

        C->>UI: Confirm pickup
        UI->>DB: Update status to Picked
        DB-->>UI: Real-time status update
        UI-->>S: Delivery picked up

        C->>UI: Update current location
        UI->>DB: Save authorized location update
        DB-->>UI: Location update
        UI-->>S: Display courier location

        R->>C: Provide delivery code
        C->>UI: Enter four-digit code
        UI->>CF: Request delivery verification
        CF->>DB: Read protected verification data
        CF->>CF: Validate identity, status, code and attempts

        alt Valid code and authorized courier
            CF->>DB: Set status Delivered in transaction
            CF-->>UI: Delivery verified successfully
            UI-->>C: Delivery completed
            DB-->>UI: Real-time status update
            UI-->>S: Delivery completed

            S->>UI: Rate courier
            UI->>DB: Save courier rating

            C->>UI: Rate sender
            UI->>DB: Save sender rating

        else Incorrect code
            CF->>DB: Increment failed attempts
            CF-->>UI: Verification rejected
            UI-->>C: Display error or attempt limit

        else Unauthorized or invalid delivery status
            CF-->>UI: Reject verification request
            UI-->>C: Display authorization error
        end
    end
```

## הסבר התרשים

תרשים הרצף מתאר את התהליך המרכזי במערכת Dakka, החל מפרסום משלוח על ידי השולח ועד להשלמת המסירה על ידי השליח.

### שלב 1 – פרסום משלוח

השולח מזין את פרטי המשלוח באמצעות ממשק האפליקציה. המערכת בודקת את תקינות הנתונים ושומרת את המשלוח בבסיס הנתונים במצב Open.

### שלב 2 – הצגת משלוחים זמינים

השליח צופה ברשימת המשלוחים הזמינים.

במסגרת שיפור פרטיות הנתונים המתוכנן, יוצגו לפני קבלת המשלוח רק נתונים כלליים, כגון אזור האיסוף, אזור המסירה, מרחק משוער, מחיר וזמן איסוף.

### שלב 3 – קבלת משלוח

כאשר השליח בוחר לקבל משלוח, המערכת מבצעת Transaction אטומי לבדיקת זמינות המשלוח ולמניעת שיבוץ כפול.

אם המשלוח זמין, הוא משויך לשליח ומצבו משתנה ל-Taken.

אם המשלוח כבר שויך לשליח אחר, בקשת הקבלה נדחית.

### שלב 4 – גישה למידע פרטי

בהתאם לתכנון שיפור הפרטיות, לאחר קבלת המשלוח השליח המשויך אליו מקבל גישה לפרטים הפרטיים הנדרשים לביצוע המשלוח.

הגישה תוגבל באמצעות הרשאות Firebase לשולח שיצר את המשלוח ולשליח המשויך אליו.

### שלב 5 – איסוף ומעקב

לאחר איסוף המשלוח, השליח מעדכן את מצבו ל-Picked.

המערכת מאפשרת לשולח לקבל עדכוני סטטוס ולעקוב אחר מיקום השליח בהתאם להרשאות.

### שלב 6 – אימות מסירה

מקבל המשלוח מוסר לשליח קוד בן ארבע ספרות.

השליח מזין את הקוד באפליקציה, והמערכת שולחת בקשת אימות ל-Cloud Functions.

האימות מתבצע בצד השרת וכולל בדיקת זהות המשתמש, שיוכו למשלוח, מצב המשלוח, תקינות הקוד ומספר הניסיונות השגויים.

לאחר אימות מוצלח, מצב המשלוח משתנה ל-Delivered.

במקרה של קוד שגוי, המערכת דוחה את הבקשה ומגבילה את מספר ניסיונות האימות לחמישה.

### שלב 7 – דירוג

לאחר השלמת המשלוח, השולח והשליח יכולים לדרג זה את זה.

הדירוגים נשמרים בבסיס הנתונים ומשמשים להצגת דירוג המשתמשים.

## תרחישים חלופיים

| תרחיש | תגובת המערכת |
|---|---|
| שני שליחים מנסים לקבל אותו משלוח | רק אחד מהם יכול לקבל את המשלוח |
| משתמש שאינו מורשה מבקש מידע פרטי | הגישה נדחית בהתאם להרשאות המתוכננות |
| השליח מזין קוד מסירה שגוי | המסירה אינה מאושרת ומספר הניסיונות מתעדכן |
| המשתמש חורג ממספר ניסיונות האימות | ניסיונות נוספים נחסמים |
| משתמש שאינו מורשה מנסה לאשר מסירה | בקשת האימות נדחית |

## הערת תכנון

התרשים מתאר את התהליך המתוכנן במערכת, לרבות רכיבים קיימים ורכיבים הנמצאים בתהליך שיפור ופיתוח.

הפרדת המידע הציבורי והפרטי נמצאת בתהליך פיתוח.

נדרשות בדיקות נוספות של הרשאות, מעקב מיקום, פעולות מקביליות ופריסת שירותי השרת בסביבת הייצור.
