# Class Diagram – Dakka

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
        +cancelDelivery()
        +trackDelivery()
        +rateCourier()
    }

    class Courier {
        +Boolean available
        +Float averageRating
        +viewAvailableDeliveries()
        +acceptDelivery()
        +updateStatus()
        +verifyDeliveryCode()
        +viewEarnings()
        +rateSender()
    }

    class Administrator {
        +manageUsers()
        +blockUser()
        +handleReports()
        +viewStatistics()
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
        -String deliveryCode
        -Integer failedAttempts
        +verifyCode()
        +checkAttempts()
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
    Delivery "1" *-- "1" DeliveryVerification : verifies
    Delivery "1" *-- "0..*" Message : contains
    Delivery "1" *-- "0..2" Rating : receives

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

### פרטיות ואבטחת מידע

במסגרת שיפור אבטחת המערכת מתוכננת הפרדה בין הנתונים הכלליים של המשלוח לבין הנתונים הפרטיים.

ישות Delivery מכילה מידע כללי, כגון אזורי איסוף ומסירה, מרחק, מחיר, זמן איסוף וסטטוס.

ישות PrivateDeliveryDetails מכילה כתובות מדויקות, שם איש קשר, מספר טלפון והערות פרטיות.

הגישה למידע הפרטי תוגבל באמצעות הרשאות Firebase לשולח שיצר את המשלוח ולשליח ששויך אליו.

ישות DeliveryVerification אחראית על אימות קוד המסירה והגבלת מספר הניסיונות השגויים בצד השרת.

### תקשורת ודירוגים

ישות Message מייצגת הודעות בין המשתמשים המשויכים למשלוח.

ישות Rating מייצגת דירוג בין השולח לשליח לאחר השלמת המשלוח.

### שירותים נוספים

- Location – עדכון מיקום השליח.
- PricingService – מנגנון המלצת מחיר הנמצא בפיתוח.
- NotificationService – שירות התראות.
- Report – דיווחים על משתמשים וטיפול בהם.

## הערת תכנון

התרשים מייצג מודל לוגי ותכנוני של המערכת ולא בהכרח מחלקות JavaScript הקיימות בפועל בקוד המקור.

הפרדת הנתונים הפרטיים, מנגנון המלצת המחיר והשלמת שירות ההתראות הם חלק מתכנון המערכת והמשך הפיתוח.
