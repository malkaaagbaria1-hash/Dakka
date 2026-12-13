# Use Case Diagram – Dakka

> **מקרא:** מקרי שימוש במסגרת מקווקווה הם **מתוכננים** (ענף `dakka-payment-system`, טרם שולבו ב-main). שאר מקרי השימוש ממומשים ב-main (Firebase Spark).

```mermaid
flowchart LR
    S["👤 Sender"]
    C["👤 Courier"]
    R["👤 Recipient"]
    A["👤 Administrator"]

    subgraph Dakka["Dakka System"]
        UC1(["Register / Login"])
        UC2(["Publish Delivery"])
        UC3(["Get Price Recommendation"])
        UC4(["View Available Deliveries"])
        UC5(["Accept Delivery"])
        UC6(["Navigate"])
        UC7(["Update Delivery Status"])
        UC8(["Track Delivery"])
        UC9(["Complete Delivery – direct (planned)"])
        UC10(["Chat"])
        UC11(["Cancel Delivery"])
        UC12(["Rate User"])
        UC13(["View Earnings"])
        UC14(["Manage Users"])
        UC15(["Handle Reports"])
        UC16(["View Statistics"])
        UC17(["Select Language"])
        UC18(["Receive Delivery"])
        UC19(["Select Payment Method (planned)"])
        UC20(["Record Cash Payment (planned)"])
        UC21(["Report Delivery Problem"])
        UC22(["View Payment Details (planned)"])
        UC23(["Request Delivery Confirmation"])
        UC24(["Confirm Delivery"])
    end

    S --- UC1
    S --- UC2
    S --- UC3
    S --- UC8
    S --- UC10
    S --- UC11
    S --- UC12
    S --- UC17
    S --- UC19
    S --- UC21
    S --- UC22
    S --- UC24

    C --- UC1
    C --- UC4
    C --- UC5
    C --- UC6
    C --- UC7
    C --- UC9
    C --- UC10
    C --- UC12
    C --- UC13
    C --- UC17
    C --- UC23
    C --- UC21

    UC9 -.->|includes| UC20

    R --- UC18

    A --- UC1
    A --- UC14
    A --- UC15
    A --- UC16
    A --- UC22

    classDef actor fill:#ffffff,stroke:#6942E8,stroke-width:2px,color:#222222
    classDef usecase fill:#F1EAFF,stroke:#6942E8,color:#222222
    classDef planned fill:#FFFFFF,stroke:#6942E8,stroke-dasharray:5 5,color:#555555

    class S,C,R,A actor
    class UC1,UC2,UC3,UC4,UC5,UC6,UC7,UC8,UC9,UC10,UC11,UC12,UC13,UC14,UC15,UC16,UC17,UC18,UC21,UC23,UC24 usecase
    class UC9,UC19,UC20,UC22 planned
```

## הסבר התרשים

התרשים מציג ארבעה שחקנים מרכזיים במערכת:

- שולח (Sender): פרסום משלוח, קבלת המלצת מחיר, בחירת אמצעי תשלום, מעקב, ביטול, תקשורת, דירוג, צפייה בפרטי תשלום ודיווח על בעיות.
- שליח (Courier): צפייה במשלוחים, קבלת משלוח, ניווט, עדכון סטטוס, השלמת מסירה וצפייה בהכנסות.
- מקבל המשלוח (Recipient): קבלת המשלוח ללא צורך בחשבון במערכת.
- מנהל המערכת (Administrator): ניהול משתמשים, טיפול בדיווחים, צפייה בנתוני פעילות ובפרטי תשלום בהתאם להרשאות.

בעת פרסום משלוח, השולח יכול לבחור בתשלום במזומן. אפשרויות תשלום בכרטיס אשראי וב-Bit מתוכננות לפיתוח עתידי.

בעת השלמת המסירה, השליח המשויך לוחץ על כפתור "נמסר". השרת בודק את הרשאות השליח ואת מצב המשלוח ומעדכן באופן אטומי את מצב המסירה והתשלום במזומן.

תיעוד התשלום במזומן מבוסס על דיווח השליח ואינו מהווה אימות עצמאי של קבלת הכסף.

מנגנון המלצת המחיר פותח ונדרשות בדיקות נוספות.

בתכנון הקודם נבחנו אפשרויות מסירה עם קוד אימות וללא קוד. התרשים הנוכחי מציג את מנגנון המסירה והתשלום החדש המוצע.

המנגנון החדש פותח ונבדק באופן ראשוני בסביבה מקומית בענף dakka-payment-system. שילובו הסופי כפוף לאישור הצוות ולהשלמת בדיקות האבטחה והאינטגרציה.

## הערת מימוש (main, Firebase Spark)

- ב-main השלמת המסירה מתבצעת בשני מקרי שימוש: השליח מבצע **Request Delivery Confirmation** (UC23), והשולח בעל המשלוח מבצע **Confirm Delivery** (UC24) לאחר שווידא שהמשלוח נמסר.
- **Complete Delivery – direct** (UC9), יחד עם מקרי השימוש של התשלום (UC19, UC20, UC22), מתארים את המנגנון המתוכנן בענף `dakka-payment-system`.
- **Report Delivery Problem** (UC21) זמין גם לשליח, דרך כפתור הדיווח בכרטיס המשלוח.
