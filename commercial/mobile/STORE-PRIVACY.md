# App Store / Google Play privacy declarations for review

Do not submit these proposed answers until checked against production settings and real devices. Review pickup order history, optional loyalty identifiers stored in the browser, kitchen staff access, third-party processors, actual retention, log content, contact availability and account deletion. Check whether the public menu requires additional user-content controls. The statements below are provisional.

On 20 December 2026 all five URLs below returned distinct HTML pages over HTTPS with status 200. This confirms reachability only.

| Field | URL |
|---|---|
| Privacy Policy | https://dakka.co.il/privacy.html |
| Terms (EULA) | https://dakka.co.il/terms.html |
| Support URL | https://dakka.co.il/help.html |
| Account deletion (required by Google Play) | https://dakka.co.il/account-deletion.html |
| Marketing URL | https://dakka.co.il/ |

Account deletion inside the app: sign in → "מחיקת חשבון" (password required). App Store guideline 5.1.1(v).

## Apple — App Privacy ("nutrition label")
Tracking: **No** (no data is used to track across apps or websites; no ad SDKs).

| Data type | Collected | Linked to user | Tracking | Purpose |
|---|---|---|---|---|
| Precise Location | Yes (courier shifts and optional destination selection) | Yes | No | App Functionality |
| Name | Yes | Yes | No | App Functionality |
| Email Address | Yes | Yes | No | App Functionality |
| Phone Number | Yes | Yes | No | App Functionality |
| Physical Address (pickup/drop-off) | Yes | Yes | No | App Functionality |
| User ID | Yes | Yes | No | App Functionality |
| Device ID (push token) | Yes | Yes | No | App Functionality |
| Emails or Text Messages (order chat) | Yes | Yes | No | App Functionality |
| Other User Content (recipient signatures and delivery instructions) | Yes | Yes | No | App Functionality |
| Photos or Videos (publishing menu photos and retaining proof of delivery, which may be required by a fleet) | Yes | Yes | No | App Functionality |
| Purchase History (delivery orders, amounts) | Yes | Yes | No | App Functionality |
| Payment information | Review | Yes for order-linked records | No | Hosted checkout is intended to collect card details. Dakka stores payment references, process and transaction tokens and a pending checkout URL. Inspect actual Grow callbacks and SDK behavior before classifying this field. |
| Crash / analytics data | No | — | — | — |

Map review for build 9 — MapKit JS and native Apple Maps use route endpoints to request directions. The native preview receives pickup and destination coordinates and language. Check location disclosures, provider handling and retention with the operator. Opening an external navigation app can also share a destination. Review that flow separately from background courier location.

Compare final answers against `ios/App/App/PrivacyInfo.xcprivacy`. The existing manifest covers purchase history. Resolve the payment classification and any SDK disclosures before submission.

App Review notes (draft):
- Background location is used only by couriers during an active delivery shift, to dispatch the nearest courier and show live tracking to the business and customer. It stops when the shift ends.
- Provide a demo courier account and a demo business account with an approved status, plus test addresses in Ra'anana.

Export compliance review. Check the built Info.plist, native dependencies, web push encryption and actual use of cryptography before confirming the export question.

## Google Play: Data safety form
- Data is collected. Leave the sharing answer open until the operator verifies contracts, processor roles and actual transfers. Include deliveries between independent merchants, fleets and couriers, public menu publication, recipient tracking links, map providers, notifications and hosted payments.
- Is data encrypted in transit? **Yes** (HTTPS only, cleartext disabled).
- Can users request deletion? **Yes**, in the app and at /account-deletion.html.

| Category | Data type | Collected | Optional? | Purpose |
|---|---|---|---|---|
| Location | Precise location | Yes | Required for couriers only | App functionality |
| Personal info | Name, Email, Phone, Address, User IDs | Yes | Required | App functionality, Account management |
| Messages | Other in-app messages (order chat) | Yes | Optional | App functionality |
| Photos and videos | Menu images and proof photos | Yes | Depends on fleet rules | App functionality |
| App activity | Signatures and other user-generated content | Yes | Depends on fleet rules | App functionality |
| Financial info | Purchase history (orders) | Yes | Required for businesses | App functionality |
| Device or other IDs | Push token | Yes | Optional | App functionality (notifications) |
| App activity | Shift activity, dispatch actions, status history, ratings and staff audit events | Yes | Depends on role | App functionality, operations and reports |

**Background location permission declaration (Play Console).** Needed because the manifest has `ACCESS_BACKGROUND_LOCATION`:
- Feature: "Live delivery tracking for couriers during an active shift."
- Video: record about 30 s on a phone. Show: start shift → the permission dialog → lock the screen → the business sees the courier moving → end shift → tracking stops.
- Foreground service type: `location` (ShiftLocationService), with a visible notification during the shift.

Review content rating and moderation. Merchant menu descriptions and images can be public. Chat stays within the order. Review reporting and takedown procedures before opening publication.
Target audience: 18+.

## Device review evidence to collect for iOS 1.0 (9) and Android 1.0.13

Use synthetic reviewers and record device, OS, build number, language, consent choice and observed result. Keep credentials, tracking URLs and customer identifiers outside the release packet.

1. Decline location and notifications separately, then enable each feature. Verify background updates stop after opt-out, logout, revoked access and shift end. Confirm what recipients can see after link rotation.
2. Check status notifications on a locked screen. Verify another signed-in user on the same handset cannot receive alerts for the previous account.
3. Trace one test deletion through authentication, active sessions, retained financial records, order chat, photos and backups. Document retained fields, reasons, access rights and expiry before finalizing the deletion notice.
4. Review manual ESC/POS downloads as local files. Station slips contain the branch, order number, timestamp, station and ordered items. Confirm storage, access and disposal practices at each merchant.
