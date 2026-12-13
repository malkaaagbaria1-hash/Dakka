# Sequence Diagram – מסירה ישירה ותשלום במזומן (מתוכנן)

> **סטטוס:** תרשים זה מתאר את המנגנון **המתוכנן** בענף `dakka-payment-system`, הדורש Cloud Functions ותוכנית Firebase Blaze. התהליך הממומש בפועל ב-main מתואר ב[תרשים הרצף של מנגנון Spark](sequence-diagram-spark.md).

```mermaid
sequenceDiagram
    autonumber

    actor S as Sender
    participant UI as Dakka Application
    participant DB as Firebase Firestore
    participant CF as Cloud Functions
    actor C as Courier
    actor R as Recipient

    Note over S,R: Delivery creation and payment initialization

    S->>UI: Enter delivery details
    S->>UI: Select cash payment
    UI->>UI: Validate delivery details
    UI->>DB: Create delivery with status Open
    UI->>DB: Save private delivery details
    DB-->>UI: Delivery created

    UI->>CF: initializePayment(orderId, cash)
    CF->>DB: Read delivery and owner information
    CF->>CF: Validate identity, ownership and payment amount

    alt Payment initialization successful
        CF->>DB: Create payment record with status Pending
        DB-->>CF: Payment record created
        CF-->>UI: Payment initialized
        UI-->>S: Show delivery status Open
    else Payment initialization failed
        CF-->>UI: Return initialization error
        UI-->>S: Display error without creating another delivery
        Note over UI,DB: Payment initialization recovery is required
    end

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

        Note over UI,DB: Authorized access to private information

        UI->>DB: Request private delivery details
        DB->>DB: Check authenticated user and assignment
        DB-->>UI: Return authorized private details
        UI-->>C: Display addresses and contact information

    else Delivery already assigned
        DB-->>UI: Reject acceptance
        UI-->>C: Delivery is no longer available
    end

    Note over S,R: Pickup and delivery completion

    opt Courier successfully assigned

        C->>UI: Confirm pickup
        UI->>DB: Update status to Picked
        DB-->>UI: Real-time status update
        UI-->>S: Delivery picked up

        opt Location permission available
            C->>UI: Update current location
            UI->>DB: Save authorized location update
            DB-->>UI: Location update
            UI-->>S: Display courier location
        end

        C->>R: Hand over delivery
        Note over C,R: Cash payment for delivery service is received
        C->>UI: Click Delivered
        UI->>CF: confirmCashPayment(orderId)

        CF->>CF: Verify authenticated user and email
        CF->>DB: Start transaction and read delivery, payment and permissions
        CF->>CF: Validate courier assignment, blocked status and delivery status

        alt Unauthorized user or invalid delivery status
            CF-->>UI: Reject completion request
            UI-->>C: Display authorization or status error

        else Delivery already completed and payment already Paid
            CF-->>UI: Return existing successful result
            UI-->>C: Delivery already completed

        else Missing or invalid payment record
            CF-->>UI: Reject completion request
            UI-->>C: Display payment record error

        else All required checks passed
            CF->>DB: Update delivery to Delivered and payment to Paid atomically

            alt Transaction successful
                DB-->>CF: Transaction committed
                CF-->>UI: Delivery completed successfully
                UI-->>C: Show completed delivery
                DB-->>UI: Real-time delivery status update
                UI-->>S: Delivery completed

                S->>UI: Rate courier
                UI->>DB: Save courier rating

                C->>UI: Rate sender
                UI->>DB: Save sender rating

            else Transaction failed
                DB-->>CF: Transaction failed
                CF-->>UI: Return technical error
                UI-->>C: Display error and allow retry
            end
        end
    end
```

## הסבר התרשים

תרשים הרצף מתאר את התהליך המרכזי במערכת Dakka, החל מפרסום משלוח ובחירת אמצעי תשלום על ידי השולח ועד להשלמת המסירה ותיעוד התשלום במזומן.

### שלב 1 – פרסום משלוח ויצירת רשומת תשלום

השולח מזין את פרטי המשלוח באמצעות ממשק האפליקציה ובוחר בתשלום במזומן.

המערכת בודקת את תקינות הנתונים ושומרת את המשלוח בבסיס הנתונים במצב Open.

לאחר יצירת המשלוח, המערכת שולחת בקשה לפונקציה initializePayment בצד השרת.

השרת בודק את זהות המשתמש, הרשאותיו, בעלותו על המשלוח ואת תקינות סכום התשלום.

לאחר בדיקה מוצלחת נוצרת רשומת תשלום במצב Pending.

סכום התשלום נשמר באגורות ובמטבע ILS.

יצירת המשלוח ויצירת רשומת התשלום מתבצעות בשלב זה כפעולות נפרדות. נדרש להשלים מנגנון התאוששות במקרה שבו המשלוח נוצר אך יצירת רשומת התשלום נכשלה.

אפשרויות תשלום באמצעות כרטיס אשראי ו-Bit מתוכננות לפיתוח עתידי.

### שלב 2 – הצגת משלוחים זמינים

השליח צופה ברשימת המשלוחים הזמינים.

במסגרת שיפור פרטיות הנתונים, יוצגו לפני קבלת המשלוח רק נתונים כלליים, כגון אזור האיסוף, אזור המסירה, מרחק משוער, מחיר וזמן איסוף.

### שלב 3 – קבלת משלוח

כאשר השליח בוחר לקבל משלוח, המערכת מבצעת Transaction אטומי לבדיקת זמינות המשלוח ולמניעת שיבוץ כפול.

אם המשלוח זמין, הוא משויך לשליח ומצבו משתנה ל-Taken.

אם המשלוח כבר שויך לשליח אחר, בקשת הקבלה נדחית.

### שלב 4 – גישה למידע פרטי

לאחר קבלת המשלוח, השליח המשויך אליו מקבל גישה לפרטים הפרטיים הנדרשים לביצוע המשלוח.

הגישה מוגבלת באמצעות הרשאות Firebase לשולח שיצר את המשלוח, לשליח המשויך אליו ולמנהל מערכת מורשה בהתאם להרשאות הנדרשות.

### שלב 5 – איסוף ומעקב

לאחר איסוף המשלוח, השליח מעדכן את מצבו ל-Picked.

המערכת מאפשרת לשולח לקבל עדכוני סטטוס ולעקוב אחר מיקום השליח בהתאם להרשאות ולזמינות נתוני המיקום.

כאשר הרשאת המיקום אינה זמינה, ניתן להמשיך להציג עדכוני סטטוס של המשלוח.

### שלב 6 – השלמת מסירה ותיעוד תשלום

בהתאם לתכנון החדש המוצע, השליח משלים את המסירה ללא צורך באישור נוסף מצד השולח.

תהליך השלמת המסירה כולל:

- מסירת המשלוח למקבל.
- קבלת התשלום במזומן עבור שירות המשלוח.
- לחיצה על כפתור "נמסר" בממשק השליח.
- שליחת בקשה לפונקציה confirmCashPayment בצד השרת.

השרת מבצע את הבדיקות הבאות:

- אימות זהות המשתמש וכתובת הדואר האלקטרוני שלו.
- בדיקת הרשאות המשתמש ותפקידו.
- בדיקת שיוך השליח למשלוח.
- בדיקה שהמשתמש אינו חסום.
- בדיקה שמצב המשלוח מאפשר השלמת מסירה.
- בדיקת רשומת התשלום ואמצעי התשלום.
- בדיקה שמצב התשלום מאפשר את השלמת הפעולה.

לאחר השלמת הבדיקות, המערכת מבצעת Transaction אטומית הכוללת:

- עדכון מצב המשלוח ל-Delivered.
- שמירת זמן השלמת המסירה.
- עדכון מצב התשלום ל-Paid.
- שמירת זמן התשלום וזהות השליח שאישר אותו.

במקרה של כשל בעדכון האטומי, לא יתבצע עדכון חלקי של מצב המשלוח והתשלום.

ניסיון חוזר לאחר השלמה מוצלחת לא ייצור רשומת תשלום נוספת.

תיעוד התשלום במזומן מבוסס על דיווח השליח ואינו מהווה אימות עצמאי של קבלת הכסף.

במקרה של מחלוקת, השולח יכול לדווח על בעיה במסירה.

### שלב 7 – דירוג

לאחר השלמת המשלוח, השולח והשליח יכולים לדרג זה את זה.

הדירוגים נשמרים בבסיס הנתונים ומשמשים להצגת דירוג המשתמשים.

## תרחישים חלופיים

| תרחיש | תגובת המערכת |
|---|---|
| שני שליחים מנסים לקבל אותו משלוח | רק אחד מהם יכול לקבל את המשלוח |
| משתמש שאינו מורשה מבקש מידע פרטי | הגישה נדחית בהתאם להרשאות |
| יצירת רשומת התשלום נכשלת | מוצגת הודעת שגיאה ונדרש מנגנון התאוששות |
| משתמש שאינו מורשה מנסה להשלים מסירה | הפעולה נדחית |
| השליח מנסה להשלים מסירה לפני איסוף המשלוח | הפעולה נדחית |
| משתמש חסום מנסה להשלים מסירה | הפעולה נדחית בהתאם להרשאות |
| רשומת תשלום חסרה במשלוח חדש | השלמת המסירה נדחית בהתאם לתכנון הנדרש |
| מתבצע ניסיון לשנות את נתוני התשלום ישירות מצד הלקוח | הפעולה נדחית |
| השליח מנסה להשלים שוב משלוח שכבר שולם | לא נוצר תשלום כפול |
| מתרחש כשל במהלך עדכון המסירה והתשלום | העדכון האטומי נכשל ללא שינוי חלקי |
| הרשאת מיקום אינה זמינה | המערכת ממשיכה להציג עדכוני סטטוס |

## הערת תכנון

התרשים מתאר את התהליך המתוכנן במערכת, לרבות רכיבים קיימים ורכיבים הנמצאים בתהליך שיפור ופיתוח.

בוצעו שינויי אבטחה ופרטיות והפרדה בין מידע ציבורי למידע פרטי בענפי הפיתוח השונים. נדרשות בדיקות נוספות ואינטגרציה בין השינויים.

בתכנון הקודם נבחנו שתי שיטות אישור מסירה, עם קוד אימות וללא קוד. התרשים הנוכחי מציג את מנגנון המסירה הישירה והתשלום במזומן המוצע.

מנגנון המסירה הישירה והתשלום במזומן פותח ונבדק באופן ראשוני בסביבה מקומית בענף dakka-payment-system.

נדרש להשלים טיפול במקרים שבהם רשומת תשלום חסרה, תוך הבחנה בין משלוחים ישנים לבין משלוחים חדשים שבהם יצירת רשומת התשלום נכשלה.

שילוב המנגנון הסופי כפוף לאישור הצוות, לבדיקות אבטחה, הרשאות, פעולות מקביליות, מעקב מיקום, התראות, אמינות תשלומים והתאמה לסביבת הייצור.

סליקה אלקטרונית, הפקת קבלות אוטומטית וטיפול בהחזרים מתוכננים לפיתוח עתידי.