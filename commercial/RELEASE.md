# Dakka commercial release candidate · 16 December 2026

This directory contains the commercial server and applications. The original Firebase application remains intact in the repository root. Work from this directory for new development. The historical presentation and sample accounts are for isolated demonstrations only.

## Running and verifying

Use Node 24 or later and local Chrome. Run `npm ci`, `npm test`, `npm run test:lan` and `node tests/legal.cjs`. Run `npm run pilot` with a dedicated data directory for real authentication. Keep production credentials out of tests. In mobile, run `npm ci` and `node preflight.cjs`. For iOS signing use a trusted Mac and the local Xcode account. The repository workflow only builds for a simulator.

## Changes in this candidate

* An approved business can publish one active pickup menu with up to 40 items for a selected branch. The business creates the branch first. Hebrew and English labels, prices in shekels, kitchen stations, a coupon and an optional loyalty program are configured in the menu editor. Publication is off by default.
* Customers can review a server-priced basket, accept the terms and request counter pickup. Cashiers and owners can accept, prepare, reject and mark tickets collected. Station filters are read-only. A shared kiosk resets after 30 seconds on the receipt screen. A personal browser can opt into a stamp card. Five collected orders earn 10% off the next non-coupon order. Rejection restores reserved stamps. This does not collect money or issue an invoice.
* Branch owners may draw an optional destination boundary. Fleet pickup radius rules still apply. Test Apple map drawing on a real device before enabling public ordering. Independent deliveries continue to use open-market zones. A pickup ticket does not create a courier delivery.
* Courier routing now supports four simultaneous jobs. Failed map routing is labeled as direct distance. Public tracking omits the branch and destination coordinates. Native push controls check the appropriate platform. The location plugin is now installed for both native shells.
* Legal drafts are versioned separately. Review LEGAL-REVIEW.md before publishing. Pending users can now reach account deletion.

## Release gates

The domain and www redirect activated on 16 December 2026. DNS propagation remains resolver-dependent. The signed Android 1.0.8 shell loads the live origin, which still serves the previous server release. Verify that the new server is present before testing the new pickup pages. MX and SPF were observed. Mailbox delivery has not been tested.

Capacitor core, CLI and both native packages are pinned to 7.6.11. The CLI-only tar dependency is overridden to 8.1.9 to address audit findings. Recheck this override when upgrading Capacitor. Use Node 24 or newer and run npm audit in both package directories before release.

No live payments, provider-specific POS certification, external courier provider, SMS, tax invoice service or store distribution were verified for this candidate. Test checkout, receipts, device permissions, real notification delivery, offline recovery, online order abuse controls and backup restoration before go-live. Validate isolated staging before moving production. The existing staging and production processes share a release directory.

Use a separate Firebase project for Android. Keep google-services.json local to the Android build. Never add server credentials to a client or a repository. Use a dedicated messaging identity with the Firebase Cloud Messaging API Admin role instead of project-wide permissions. Run mobile/preflight.cjs with DAKKA_REQUIRE_FCM=1 to fail closed on absent or inconsistent settings. Confirm actual delivery with a real device. Do not deploy the legacy project's rules or hosting.
