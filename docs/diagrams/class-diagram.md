# Class Diagram – Dakka

> **מקרא:** מחלקות המסומנות `<<planned>>` מתארות את התכנון בענף `dakka-payment-system`, וטרם שולבו ב-main. שאר הישויות קיימות ב-main כמסמכים ב-Firestore או כלוגיקה ב-`public/db.js` וב-`public/index.html`.

```mermaid
classDiagram
    direction TB

    class User {
        +String uid
        +String name
        +String email
        +String role
        +String language
        +login()
        +logout()
        +selectLanguage()
    }

    class Sender {
        +publishDelivery()
        +selectPaymentMethod()
        +viewPaymentDetails()
        +cancelDelivery()
        +trackDelivery()
        +rateCourier()
        +confirmDelivery()
        +reportDeliveryProblem()
    }

    class Courier {
        +Boolean available
        +Float averageRating
        +viewAvailableDeliveries()
        +acceptDelivery()
        +updateStatus()
        +requestDeliveryConfirmation()
        +completeDelivery()
        +viewEarnings()
        +rateSender()
    }

    class Administrator {
        +manageUsers()
        +blockUser()
        +handleReports()
        +viewStatistics()
        +viewPaymentDetails()
    }

    class Delivery {
        +String deliveryId
        +String senderId
        +String courierId
        +String pickupArea
        +String destinationArea
        +Float distance
        +Float price
        +String pickupTime
        +String status
        +DateTime deliveryRequestedAt
        +DateTime deliveredAt
        +create()
        +accept()
        +updateStatus()
        +cancel()
    }

    class PrivateDeliveryDetails {
        +String pickupAddress
        +String destinationAddress
        +String contactName
        +String phoneNumber
        +String privateNotes
        +checkAccess()
    }

    class DeliveryVerification {
        +checkCourierAuthorization()
        +checkDeliveryStatus()
        +checkVerifiedUser()
        +checkBlockedUser()
        +completeDelivery()
    }

    class Payment {
        <<planned>>
        +String orderId
        +String ownerUid
        +String paymentMethod
        +String paymentStatus
        +Integer amount
        +String currency
        +String receiptEmail
        +String receiptId
        +String confirmedBy
        +DateTime createdAt
        +DateTime updatedAt
        +DateTime paidAt
    }

    class PaymentService {
        <<planned>>
        +initializePayment()
        +confirmCashPayment()
        +validatePaymentAmount()
        +validateReceiptEmail()
        +requireVerifiedUser()
        +requireOrderOwner()
        +createPaymentRecord()
    }

    class Message {
        +String messageId
        +String deliveryId
        +String authorId
        +String content
        +DateTime timestamp
        +send()
    }

    class Rating {
        +String ratingId
        +String reviewerId
        +String reviewedUserId
        +Integer score
        +submitRating()
    }

    class Location {
        +Float latitude
        +Float longitude
        +DateTime lastUpdate
        +updateLocation()
    }

    class PricingService {
        +Float distance
        +String region
        +calculateRecommendedPrice()
    }

    class NotificationService {
        +sendNewDeliveryNotification()
        +sendStatusNotification()
    }

    class Report {
        +String reportId
        +String reporterId
        +String reportedUserId
        +String reason
        +String status
        +submitReport()
    }

    User <|-- Sender
    User <|-- Courier
    User <|-- Administrator

    Sender "1" --> "0..*" Delivery : publishes
    Courier "0..1" --> "0..*" Delivery : accepts

    Delivery "1" *-- "1" PrivateDeliveryDetails : contains
    Delivery ..> DeliveryVerification : verifies
    Delivery "1" *-- "0..1" Payment : payment record
    Delivery "1" *-- "0..*" Message : contains
    Delivery "1" *-- "0..2" Rating : receives

    Sender "1" --> "0..*" Payment : owns
    Sender ..> PaymentService : initializes
    Courier ..> PaymentService : completes cash delivery
    Administrator ..> Payment : authorized access

    PaymentService ..> Payment : manages
    PaymentService ..> Delivery : updates atomically
    PaymentService ..> DeliveryVerification : authorization

    User "1" --> "0..*" Message : sends
    User "1" --> "0..*" Rating : submits
    User "1" --> "0..*" Report : submits

    Courier "1" --> "0..1" Location : updates
    Administrator --> Report : manages

    Delivery ..> PricingService : price recommendation
    Delivery ..> NotificationService : notifications
```

## הסבר התרשים

התרשים מציג את הישויות הלוגיות המרכזיות במערכת Dakka ואת הקשרים ביניהן.

### משתמשים

ישות User מייצגת את המאפיינים והפעולות המשותפים למשתמשי המערכת.

ממנה נגזרות שלוש ישויות מרכזיות:

- Sender – שולח המשלוח.
- Courier – שליח.
- Administrator – מנהל המערכת.

### ניהול משלוחים

ישות Delivery מייצגת משלוח ואת הנתונים הכלליים שלו.

כל משלוח משויך לשולח אחד ויכול להיות משויך לכל היותר לשליח אחד.

השלמת המסירה מתבצעת על ידי השליח המשויך לאחר איסוף המשלוח ובדיקת הרשאותיו בצד השרת.

### פרטיות ואבטחת מידע

במסגרת שיפור אבטחת המערכת מתוכננת הפרדה בין הנתונים הכלליים של המשלוח לבין הנתונים הפרטיים.

ישות Delivery מכילה מידע כללי, כגון אזורי איסוף ומסירה, מרחק, מחיר, זמן איסוף וסטטוס.

ישות PrivateDeliveryDetails מכילה כתובות מדויקות, שם איש קשר, מספר טלפון והערות פרטיות.

בהתאם לתכנון המעודכן, הגישה למידע הפרטי תוגבל באמצעות הרשאות Firebase לשולח שיצר את המשלוח, לשליח ששויך אליו ולמנהל מערכת מורשה, בהתאם להרשאות הנדרשות.

ישות DeliveryVerification מייצגת באופן לוגי את בדיקות ההרשאה, זהות השליח, אימות המשתמש, חסימת משתמשים ומצב המשלוח בצד השרת.

המערכת נדרשת למנוע השלמת מסירה לפני איסוף המשלוח או על ידי משתמש שאינו מורשה.

בתכנון הקודם נבחנו מנגנוני מסירה עם קוד אימות וללא קוד. בתכנון החדש המוצע, השליח משלים את המסירה ישירות ללא אישור נוסף מצד השולח.

### מערכת התשלומים

ישות Payment מייצגת רשומת תשלום המשויכת למשלוח ולשולח שיצר אותו.

רשומת התשלום כוללת את אמצעי התשלום, מצב התשלום, סכום התשלום באגורות, מטבע ILS וזמני היצירה, העדכון והתשלום.

ישות PaymentService מייצגת את הלוגיקה העסקית של מערכת התשלומים בצד השרת.

תחומי האחריות שלה כוללים:

- יצירת רשומת תשלום.
- בדיקת זהות המשתמש והרשאותיו.
- אימות בעלות השולח על המשלוח.
- בדיקת תקינות סכום התשלום.
- השלמת מסירה ועדכון מצב התשלום במזומן.
- מניעת רישום כפול של תשלום.
- שמירה על עקביות בין מצב המשלוח למצב התשלום.

בתשלום במזומן, רשומת התשלום נוצרת במצב Pending. בעת השלמת המסירה, מצב המשלוח מתעדכן ל-Delivered ומצב התשלום מתעדכן ל-Paid באמצעות Transaction אטומית.

הקשר בין Delivery ל-Payment מוגדר כ-0..1 כדי לייצג גם משלוחים קיימים ללא רשומת תשלום ואת האפשרות לכשל ביצירת הרשומה. במשלוח חדש עם תשלום במזומן נדרשת רשומת תשלום תקינה לפני השלמת המסירה.

תיעוד התשלום במזומן מבוסס על דיווח השליח ואינו מהווה אימות עצמאי של קבלת הכסף.

הגישה לרשומות התשלום מוגבלת לשולח בעל המשלוח ולמנהל מערכת מורשה. עדכון רשומות התשלום מתבצע בצד השרת בלבד.

שילוב תשלום באמצעות כרטיס אשראי ו-Bit, הפקת קבלות וטיפול בהחזרים מתוכננים לפיתוח עתידי.

### תקשורת ודירוגים

ישות Message מייצגת הודעות בין המשתמשים המשויכים למשלוח.

ישות Rating מייצגת דירוג בין השולח לשליח לאחר השלמת המשלוח.

### שירותים נוספים

- Location – עדכון מיקום השליח.
- PricingService – מנגנון המלצת מחיר שפותח ונדרשות בדיקות נוספות לאימות תקינותו.
- NotificationService – שירות התראות.
- Report – דיווחים על משתמשים וטיפול בהם.

## הערת תכנון

התרשים מייצג מודל לוגי ותכנוני של המערכת ולא בהכרח מחלקות JavaScript הקיימות בפועל בקוד המקור.

בוצעו שינויי אבטחה, פרטיות, תמחור והתראות בענפי הפיתוח השונים. נדרשות בדיקות נוספות ואינטגרציה בין השינויים.

מנגנון המסירה הישירה והתשלום במזומן פותח ונבדק באופן ראשוני בסביבה מקומית בענף dakka-payment-system.

שילוב המנגנון הסופי כפוף לאישור הצוות, לבדיקות אבטחה, לטיפול בכשלים ביצירת רשומות תשלום ולהתאמה לסביבת הייצור.

## הערת מימוש (main, Firebase Spark)

- **השלמת מסירה ב-main:** `Courier.requestDeliveryConfirmation()` שומר את `deliveryRequestedAt`, ולאחר מכן `Sender.confirmDelivery()` משנה את הסטטוס ל-Delivered. הרשאות הפעולות נאכפות בכללי האבטחה של Firestore.
- `Courier.completeDelivery()` (מסירה ישירה), `Sender.selectPaymentMethod()` ו-`Sender.viewPaymentDetails()`, יחד עם המחלקות `Payment` ו-`PaymentService`, מתארים את המנגנון המתוכנן.
- `PrivateDeliveryDetails` ממומשת ב-main כתת-אוסף `orders/{id}/private/contact`, ו-`Location` כמסמך `orders/{id}/live/pos`.
