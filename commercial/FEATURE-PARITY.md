# Dakka feature parity (DelivApp public functions + Dakka's own open market)

Reference: public DelivApp documentation (delivapp.com/il/en/docs, delivapp.com/il/he) read on 16-12-2026. Dakka does not copy DelivApp's code, brand or design; every function is implemented independently.

Status legend:
- **Done**: implemented and tested automatically (the test is named).
- **Partial**: works, but a documented capability is still missing.
- **External**: the code is ready, but it waits on a third party (credentials, store approval, a device or a lawyer). It is **not** counted as a real integration.
- **Missing**: not yet built.

Test files: `tests/parity.cjs` (parity functions, controlled clock), `tests/ui-check.cjs` (real Chrome: admin, contractor, customer delivery), `tests/screens.cjs` (UI states), `tests/commercial.cjs` (pilot/POS/security), `tests/features.cjs` (features), `tests/notify.cjs` (push), `tests/online.cjs` (live server), `tests/load.cjs` (load), `tests/lan.cjs` (devices on the LAN), `tests/legal.cjs` (legal pages).

## 1. Delivery companies (fleet management)

| Function | Status | Evidence / note |
|---|---|---|
| Company account, team invite links (restaurant / courier), single-use | Done | commercial: "invite links…single-use"; online |
| Staff: dispatcher role with an allow-list, owner removes it instantly | Done | features: "Staff…" |
| Courier shifts: start/end, zone, vehicle, radius, pause (Away) | Done | screens; commercial "courier phone session…GPS" |
| Planned shifts (shift schedule) per courier | Done | screens "company, zone, schedule…" |
| Auto dispatch (nearest available courier, load-aware) | Done | commercial "POS…auto-dispatch"; online |
| Manual dispatch / reassign / release | Done | features "Staff" (assign); screens |
| Courier reply window, then auto-reassign to the next courier | Done | `fleetRules.reply` (30–600 s); features "Contractor rules" |
| Block courier decline | Done | features "Contractor rules" |
| Several simultaneous orders per courier (1–4), optimized pickup/drop-off route | Done | commercial "deliveries-per-courier limit"; `route()` unit tests |
| Delivery zones (radius zones), restaurant boundary polygons | Done | screens "zone"; features pickup |
| Zone polygons for the company: draw circle/polygon on Apple Maps, colors, price per zone, restaurant/courier links, auto drop zone, coverage warn/block | Done | zones (server) + zones-ui (real Chrome + MapKit on staging) |
| Pricing: base + per-km by Apple road distance, zone surcharge | Done | online "priced by Apple road distance" |
| Courier pay (wage), commission, settlements, CSV, print sheet | Done | screens "branches…settlement, CSV and print sheet" |
| Named courier pay templates (evening tariff, etc.) | Done | parity "Courier pay templates" |
| Reports: deliveries, money, per courier/business | Done | screens "isolated manager report" |
| Live map of couriers and orders (Apple MapKit) | Done | fleet-map test; Apple live test |
| Workload modes (normal/busy/peak: extra minutes + surcharge %) | Done | parity "Workload modes"; ui-check |
| Telegram order bot | Missing | not planned for the first release |

## 2. Restaurants / businesses

| Function | Status | Evidence / note |
|---|---|---|
| Independent self-signup, admin approval | Done | features "Self sign-up" |
| Branches, addresses, delivery boundary | Done | screens "branches"; features |
| Cashier staff with permissions | Done | features "Staff" |
| Pause / resume order intake (also blocks POS and pickup orders) | Done | features "Contractor rules…restaurant can pause orders" |
| POS connection: signed webhook, custom field mapping, simulator, status callback | Done | commercial POS x6; features POS |
| Tabit / other named POS vendors | External | mapping is ready; needs the vendor's API spec and approval |
| Automatic order intake (auto-approve up to a price limit) | Done | features POS "price limit enforced" |
| Digital menu (up to 40 items), prices, kitchen stations, coupon | Done | features "Pickup…kitchen permissions" |
| Menu extras / modifiers (up to 8 per item, priced on the server) | Done | parity "Menu extras"; ui-check (browser) |
| Item images, per-item availability hours | Done | crew "Menu: item photos…" |
| Scheduled orders (30 min–7 days) | Done | features "Scheduled orders" |
| Self-pickup ordering and kiosk mode | Done | features "Mobile Chrome pickup kiosk" |
| Chat with the courier per order | Done | features "Order chat" |
| Kitchen printer (ESC/POS) | Partial | browser print of the delivery sheet; no direct Bluetooth/Wi-Fi printer driver |

## 3. Courier app

| Function | Status | Evidence / note |
|---|---|---|
| Signup by invite or open-market self-signup with approval | Done | features "Self sign-up" |
| Document verification (licence, ID) | Partial | admin approves manually from the contact details; no document upload (privacy review needed) |
| Shift / availability, background GPS (native token) | Done | commercial "native background GPS token" |
| Push notifications: Web Push, APNs | Done (code) / External (device) | notify tests; not yet received on a physical phone |
| Android push (FCM) | External | needs a separate Firebase project (owner approval) |
| Accept / decline / acknowledge offers | Done | features; commercial |
| Navigation: Apple Maps, Google Maps, Waze | Done | screens (links) |
| Proof of delivery: PIN, cash confirmation | Done | online "delivery with PIN + cash confirmation" |
| Proof of delivery: photo (required by company rule) | Done | features "Contractor rules" |
| Delivery only within the drop-off radius | Done | features "Contractor rules" |
| Earnings, history, settlements | Done | screens "settlements" |
| Signature capture (finger, optional or required by company rule) | Done | crew + crew-ui (pointer drawing on a phone-size screen) |

## 4. Customers

| Function | Status | Evidence / note |
|---|---|---|
| Live tracking link (signed, no personal data) | Done | commercial "Customer tracking link"; online |
| Online cart, price check on the server, pickup order | Done | features "Pickup" |
| Online delivery ordering by the end customer (address/location, phone, zone, minimum, fee; pay the courier) | Done | parity "customer delivery order"; ui-check (browser, ₪60 order) |
| Online card payment for customer orders | External | Grow (see below) |
| Card payment (Grow) | External | flow tested against a fake Grow; needs Grow sandbox and live approval |
| Rating of deliveries | Done | screens "support, rating" |
| Complaints / support tickets, admin resolution | Done | screens "support"; admin |
| Coupons; loyalty stamp card (10% after 5 pickups) | Done | features "Pickup…coupon"; cart tests |
| Cancellation (before the courier) and refund | Done (refund pending Grow sandbox) | cancellation done; full card refund by the contractor or admin through Grow refundTransaction, once per payment, provider decline keeps it refundable (tests/features.cjs). Needs a real Grow sandbox run |
| Tips for the courier | Missing | needs a payment decision |

## 5. Dakka open market (Dakka's own feature)

| Function | Status | Evidence / note |
|---|---|---|
| Independent restaurants ↔ independent couriers | Done | features "Open market" |
| Market quote (distance price, platform share) | Done | features; `marketRates` |
| Offer to nearby available couriers; first to accept wins | Done | features "Open market" |
| Choose the courier automatically by distance/load/availability/rating (exclusive 60 s offer) | Done | parity "Open market auto-offer", "Ratings" |
| Delivery companies taking market jobs with their own couriers | Done | parity "Delivery companies in the open market" |
| Commissions and settlements by the admin | Done | screens; `settle` for market orders |
| Disputes (support ticket → admin resolve) | Done | screens "support…admin" |

## 6. Platform admin

| Function | Status | Evidence / note |
|---|---|---|
| Admin panel: approvals, block/unblock, companies, tickets | Done | screens "admin"; features |
| Flexible company pricing from the admin panel: monthly fee, fee per delivery, commission %, free trial, discount (with end date) | Done | parity "Admin pricing"; ui-check |
| Monthly billing statement per company | Done | parity (billing); ui-check |
| Tax invoices | External | needs an invoicing provider (Green Invoice / iCount, etc.) and approval |
| System health: monitoring, uptime, DB size, backups | Done | admin `system` panel; `deploy/monitor.sh` on the server |
| Backups: daily DB, restore tested | Done | commercial "consistent database backup"; restore is not yet rehearsed on the server |
| Security: tenant isolation, throttling, HTTPS/HSTS/CSP, sessions | Done | commercial; online |
| Account deletion and consent records | Done | features "Legal consent…" |

## 7. Launch

| Item | Status | Note |
|---|---|---|
| dakka.co.il with HTTPS, www redirect | Done | live since 16-12-2026 |
| Android APK/AAB signed | Done | 1.0.8 on Desktop\Dakka-Android; not yet tested on a phone |
| Google Play | External | developer account ($25) needs approval |
| iPhone TestFlight | External | needs a Mac or the GitHub macOS runner with the App Store Connect key |
| Official email (ImprovMX) | External | MX visible; mailbox delivery not proven |
| Legal pages (10, Hebrew/English) | Partial | drafts; lawyer review in LEGAL-REVIEW.md |
| Device, security and load tests | Partial | load and security done; real-phone tests pending |

## Added 16/12/2026 (evening)

| Function | Status | Evidence / note |
|---|---|---|
| Time-of-day pricing (hours/days, across midnight, Israel time at pickup) | Done | crew + crew-ui |
| Courier bonuses and deductions | Done | crew + crew-ui |
| Cash held by couriers until settlement | Done | crew |
| Attendance hours per courier (today / 7 days / month) | Done | crew-ui |
| Courier performance (deliveries, avg time, on-time %, rating) | Done | screens (renders from real orders) |
| Contractor reorders a courier's stops | Done | crew |
| Shifts only as scheduled by the contractor (rule) | Done | crew |
| Per-restaurant price cap and km included in base price | Done | crew |
| Load test: 3000 synthetic orders, 0 duplicates, 0 double-accepts | Done | LOADTEST.md |
