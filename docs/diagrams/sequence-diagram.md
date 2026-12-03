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
    S->>UI: Select confirmation method (default: with code)
    UI->>UI: Validate delivery details
    UI->>DB: Create delivery with selected confirmation method
    UI->>DB: Save private delivery details
    opt Confirmation with code selected
        UI->>CF: Request secure code generation
        CF->>DB: Store protected delivery code
    end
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

               alt Confirmation with code selected
            R->>C: Provide delivery code
            C->>UI: Enter four-digit code
            UI->>CF: Request delivery verification with code
        else Confirmation without code selected
            C->>UI: Confirm delivery without code
            UI->>CF: Request delivery confirmation without code
        end

        CF->>DB: Read protected verification data
        CF->>CF: Validate identity, assignment, status and confirmation method

        alt Unauthorized or invalid delivery status or method
            CF-->>UI: Reject confirmation request
            UI-->>C: Display authorization error

        else Attempt limit reached for code verification
            CF-->>UI: Reject verification request
            UI-->>C: Display attempt limit message

        else Incorrect required code
            CF->>DB: Increment failed attempts atomically
            CF-->>UI: Verification rejected
            UI-->>C: Display error or attempt limit

        else All required checks passed
            CF->>DB: Set status Delivered and save delivery time in transaction
            CF-->>UI: Delivery confirmed successfully
            UI-->>C: Delivery completed
            DB-->>UI: Real-time status update
            UI-->>S: Delivery completed

            S->>UI: Rate courier
            UI->>DB: Save courier rating

                       C->>UI: Rate sender
            UI->>DB: Save sender rating
        end
    end
```

## הסבר התרשים

תרשים הרצף מתאר את התהליך המרכזי במערכת Dakka, החל מפרסום משלוח על ידי השולח ועד להשלמת המסירה על ידי השליח.

### שלב 1 – פרסום משלוח

השולח מזין את פרטי המשלוח באמצעות ממשק האפליקציה. המערכת בודקת את תקינות הנתונים ושומרת את המשלוח בבסיס הנתונים במצב Open.
בעת פרסום המשלוח, השולח בוחר את שיטת אישור המסירה: עם קוד אימות או ללא קוד. ברירת המחדל המתוכננת היא מסירה עם קוד אימות. שיטת המסירה נשמרת במערכת ואינה ניתנת לשינוי לאחר פרסום המשלוח.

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

### שלב 6 – אישור מסירה

בהתאם לתכנון המעודכן, המערכת תומכת בשתי שיטות מתוכננות לאישור המסירה.

**מסירה עם קוד אימות:**

- מקבל המשלוח מוסר לשליח קוד בן ארבע ספרות.
- השליח מזין את הקוד באפליקציה.
- המערכת שולחת בקשת אימות ל-Cloud Functions.
- השרת בודק את תקינות הקוד ואת מספר הניסיונות השגויים.
- לאחר חמישה ניסיונות שגויים, ניסיונות אימות נוספים נחסמים.

**מסירה ללא קוד אימות:**

- השליח מאשר את השלמת המסירה באמצעות ממשק האפליקציה.
- השרת בודק שהשולח בחר מראש באפשרות מסירה ללא קוד.
- השליח אינו יכול לעקוף את דרישת הקוד כאשר הוא נדרש.

**בדיקות משותפות לשתי שיטות המסירה:**

- אימות זהות המשתמש והרשאותיו.
- בדיקת שיוך השליח למשלוח.
- בדיקה שהמשתמש אינו חסום.
- בדיקה שמצב המשלוח הוא Picked.
- בדיקת התאמה לשיטת המסירה שנבחרה.

רק לאחר השלמת כל הבדיקות הנדרשות, מצב המשלוח משתנה ל-Delivered באמצעות Transaction בצד השרת, וזמן השלמת המסירה נשמר במערכת.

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
| השליח מנסה לאשר מסירה ללא קוד כאשר נדרש קוד | בקשת אישור המסירה נדחית |
| השליח מנסה לשנות את שיטת המסירה שנבחרה | הפעולה נדחית |
| השליח מנסה להשלים מסירה לפני איסוף המשלוח | בקשת אישור המסירה נדחית |
| משתמש חסום מנסה להשלים מסירה | הפעולה נדחית בהתאם להרשאות |
| נבחרה מסירה ללא קוד וכל בדיקות ההרשאה הצליחו | המסירה מאושרת בהתאם לתכנון המערכת |

## הערת תכנון

התרשים מתאר את התהליך המתוכנן במערכת, לרבות רכיבים קיימים ורכיבים הנמצאים בתהליך שיפור ופיתוח.

בוצעו שינויי אבטחה ופרטיות והפרדה בין מידע ציבורי למידע פרטי בענפי הפיתוח השונים. נדרשות בדיקות נוספות ואינטגרציה בין השינויים.

התרשים כולל שתי שיטות מתוכננות לאישור המסירה: עם קוד אימות או ללא קוד. התמיכה המלאה בשתי השיטות טרם אומתה מול הגרסה העדכנית בענף main.

נדרשות בדיקות נוספות של אימות מסירה, הרשאות, מעקב מיקום, פעולות מקביליות, התראות ופריסת שירותי השרת בסביבת הייצור.
