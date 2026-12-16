# Dakka commercial release candidate · 16 December 2026

This directory contains the commercial server and applications. The original Firebase application remains intact in the repository root. Work from this directory for new development. The historical presentation and sample accounts are for isolated demonstrations only.

## Running and verifying

See RELEASE_READINESS.md for evidence and launch steps. Use Node 24 or later and local Chrome. Run `npm ci`, `npm test`, `npm run test:lan` and `node tests/legal.cjs`. Use an empty test secrets directory and dedicated data directory. In mobile, run `npm ci` and `node preflight.cjs`. Manual Codemagic workflows cover simulator, TestFlight and App Store review.

## Changes in this candidate

* An approved business can publish one menu per branch with up to 40 items. Configure Hebrew and English labels, images, availability hours, extras, kitchen stations, coupon, loyalty and customer delivery rules. Reports can be reviewed in the admin panel. A hidden menu remains hidden across edits until an administrator restores it.
* Customers can review a server-priced basket, accept the terms and request counter pickup. Cashiers and owners can accept, prepare, reject and mark tickets collected. Station filters are read-only. A shared kiosk resets after 30 seconds on the receipt screen. A personal browser can opt into a stamp card. Five collected orders earn 10% off the next non-coupon order. Rejection restores reserved stamps. This does not collect money or issue an invoice.
* Branch boundaries, distance and zone minimums apply at checkout. A business can dispatch a ready delivery ticket from the kitchen. Confirmed tickets carry the merchant cash amount into courier settlement. Record a direct cash tip separately from the delivery fee. This is bookkeeping only.
* Courier routing now supports four simultaneous jobs. Failed map routing is labeled as direct distance. Public tracking omits the branch and destination coordinates. Native push controls check the appropriate platform. The location plugin is now installed for both native shells.
* Legal drafts are versioned separately. Review LEGAL-REVIEW.md before publishing. Pending users can now reach account deletion.

## Release gates

Android 1.0.10 targets the live domain. Its native shell does not install the release candidate server. Use isolated staging for browser verification. Support and business mail were received per owner. Check info forwarding after ImprovMX login.

Capacitor core, CLI and both native packages are pinned to 7.6.11. The CLI-only tar dependency is overridden to 8.1.9 to address audit findings. Recheck this override when upgrading Capacitor. Use Node 24 or newer and run npm audit in both package directories before release.

Live payments, provider-specific POS certification, external courier providers, SMS, tax invoicing and store distribution remain open. Inventory and independently verify approved POS providers before deployment. Configure DAKKA_POS_CALLBACK_ORIGINS with comma-separated HTTPS origins without paths or trailing slashes. Unapproved callbacks stay queued. Confirm browser push-provider compatibility and device permissions. Staging has a separate service user, release directory and data.

Use the existing isolated Android Firebase project. Keep google-services.json local to the Android build. Keep the send-only identity on the server. Run mobile/preflight.cjs with DAKKA_REQUIRE_FCM=1 to fail closed on absent or inconsistent settings. Confirm delivery on a real device. Do not deploy the legacy project's rules or hosting.
