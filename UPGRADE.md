# Dakka security upgrade — 2026-12-01

## Changes
- Verified email required for order reads, creation, acceptance and status changes. Anonymous login remains available for registration only.
- Public order documents expose a price, schedule, sender labels and approximate pickup coordinates (~1 km), not exact addresses, delivery notes or drop-off coordinates. Exact route data is loaded by the sender, assigned courier or admin from a private document. WhatsApp sharing includes the link and price only. A courier sees full addresses after accepting; approximate pickup and trip distance remain available before acceptance.
- Delivery requires the existing callable function and a four-digit code. The sender sees the code. Five incorrect attempts lock delivery; support must investigate/reset using privileged tooling. Direct client delivery is denied. Existing demo collections are disabled because the active UI does not use them.
- New-order push is limited to recently active couriers with location within 15 km (chosen default), excluding blocked users. If geocoding or location permission is missing, no proximity push is sent. This is straight-line distance, not driving distance. Availability requires an explicit start each session; general location watch stops on offline or role switch. Active delivery tracking remains separate. Proximity coordinates are stored with tokens and are not readable by clients. Presence expires after two minutes.
- Tightened field validation, HTML escaping, cleanup trigger for deleted order subcollections and live-position cleanup on delivery/cancellation.
- Bit is explicitly manual, not payment verification. No payment gateway, merchant credentials, native app signing or store publication is included.

## Important: migration and deployment
Do not deploy only the HTML. The UI, rules and functions depend on one another. Back up Firestore first; arrange a maintenance window and stop old clients before the upgrade. Existing orders do not appear in the public courier feed until migrated. Existing owners and assigned couriers can still read their own legacy orders under the new rules. Old clients are incompatible with the new privacy rules.

1. Install Node.js 20, Java (for the Firestore emulator), Firebase CLI (`npm install -g firebase-tools`), and project dependencies (`npm install`, `npm --prefix functions install`).
2. Run `npm test` (JavaScript and JSON syntax checks). Run `npm run emulate` and open `http://localhost:5000`. Auth, Firestore and Functions use the local `demo-dakka` project. Do not test push against real customers. Verify the test accounts through the Auth emulator verification links. The standalone admin page currently connects to its configured project, so do not use it against production during local testing; use Emulator UI for admin data inspection.
3. Complete the manual integration checks below before production. Verify the existing project ID and admin account; do not assume credentials are correct. Cloud Functions require a suitably configured Firebase billing plan.
4. Export/backup the existing database. With authorized Application Default Credentials and explicit `GCLOUD_PROJECT` set to the correct production project, run `node functions/migrate-orders.cjs` for a dry run. Review the count. Apply with `node functions/migrate-orders.cjs --apply` only after maintenance begins and a backup is verified. The script moves exact routes into private documents and creates missing codes. No migration was executed as part of this ZIP. Existing active jobs need the sender to communicate their delivery code.
5. Deploy rules, functions and hosting together (`firebase deploy --only firestore,functions,hosting --project YOUR_VERIFIED_PROJECT_ID`). Re-test with controlled accounts; only then reopen public access. Review logs and rollback plan. Existing notification tokens may require re-enabling notifications.

## Manual integration acceptance checklist (not executed in this review)
- Anonymous/unverified accounts cannot query or create orders; verified sender can create valid order and see code/address.
- Second verified courier sees only public summary, cannot read private contact/code; simultaneous acceptance from two couriers yields a single winner. Winner sees full route/contact.
- Direct update to delivered is rejected; valid code succeeds via callable, invalid code increments attempts and five failures lock. Sender can rate only after delivery.
- Invalid price, oversized note, malicious HTML strings and invalid status are rejected or safely displayed.
- Online nearby courier receives push, offline/distant/blocked courier does not. No location permission: no proximity push. Confirm foreground and background FCM behavior on supported devices.
- Offline stops general location watch; active delivery location is cleared after delivery/cancellation. Deleting an order eventually removes nested private, code, chat and live data; test trigger retries.
- Test admin with authorized and unauthorized accounts, profile signup/signout, three languages, mobile layouts, PWA installation, and real payment handoff (manual only).

## Verification performed
`npm test`: passed all included JS/inline scripts and JSON syntax checks. Firebase rules were edited and inspected but not compiled against a running emulator here. No real Firebase deployment, credentials, end-to-end browser testing, device testing, or external payment testing was performed. This is a candidate upgrade, not a production certification.

## Account roles (restaurant isolation)
- New accounts choose restaurant (`rest`) or courier (`drv`) at registration. Existing accounts without a role must choose once. The role is immutable through client rules; use separate accounts for both roles. Users with mixed legacy history should contact the administrator before choosing; the opposite-role history will not be visible. No legacy order is deleted by this change.
- Roles are self-selected, not proof of restaurant/courier identity. Admin approval is not implemented.
- Deploy rules, functions and hosting together after testing and the previous privacy migration. Old clients without a role will fail closed.
- Authorization regression tests: install `npm install --save-dev @firebase/rules-unit-testing@3 firebase@10`, then run `firebase emulators:exec --only firestore --project demo-dakka "node tests/roles.cjs"`. Do not run against production.
