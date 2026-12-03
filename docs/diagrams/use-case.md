# Use Case Diagram – Dakka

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
        UC9(["Verify Delivery Code"])
        UC10(["Chat"])
        UC11(["Cancel Delivery"])
        UC12(["Rate User"])
        UC13(["View Earnings"])
        UC14(["Manage Users"])
        UC15(["Handle Reports"])
        UC16(["View Statistics"])
        UC17(["Select Language"])
        UC18(["Provide Delivery Code"])
        UC19(["Select Delivery Confirmation Method"])
        UC20(["Confirm Delivery Without Code"])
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
    C --- UC20

    R --- UC18
    UC18 -.-> UC9

    A --- UC1
    A --- UC14
    A --- UC15
    A --- UC16

    classDef actor fill:#ffffff,stroke:#6942E8,stroke-width:2px,color:#222222
    classDef usecase fill:#F1EAFF,stroke:#6942E8,color:#222222

    class S,C,R,A actor
    class UC1,UC2,UC3,UC4,UC5,UC6,UC7,UC8,UC9,UC10,UC11,UC12,UC13,UC14,UC15,UC16,UC17,UC18,UC19,UC20 usecase
```

## הסבר התרשים

התרשים מציג ארבעה שחקנים מרכזיים במערכת:

- שולח (Sender): פרסום משלוח, קבלת המלצת מחיר, בחירת שיטת אישור המסירה, מעקב, ביטול, תקשורת ודירוג.
- שליח (Courier): צפייה במשלוחים, קבלת משלוח, ניווט, עדכון סטטוס, אישור מסירה בהתאם לשיטה שנבחרה וצפייה בהכנסות.
- מקבל המשלוח (Recipient): מסירת קוד המסירה לשליח כאשר נבחרה מסירה עם קוד, ללא צורך בחשבון במערכת.
- מנהל המערכת (Administrator): ניהול משתמשים, טיפול בדיווחים וצפייה בנתוני פעילות.

בהתאם לתכנון המערכת, השולח בוחר את שיטת אישור המסירה בעת פרסום המשלוח. השליח אינו רשאי לשנות את השיטה שנבחרה או לעקוף את דרישת קוד האימות.

מנגנון המלצת המחיר פותח ונדרשות בדיקות נוספות.

התרשים מתאר את התכנון המעודכן של המערכת. התמיכה בשתי שיטות המסירה דורשת השלמת אינטגרציה ובדיקות אבטחה ותפקוד.

