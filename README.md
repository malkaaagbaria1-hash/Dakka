# Dakka · דקה
**Delivery dispatch for Israeli businesses and independent couriers**
College presentation · 20 December 2026 · Commercial candidate RC22.3

[Download the offline kit](https://github.com/malkaaagbaria1-hash/Dakka/releases/download/college-2026-12-20/Dakka-College-20-12-2026.zip) · [Presentation](docs/college/PRESENTATION.md) · [Interface gallery](docs/college/GALLERY.md) · [Requirements and design](docs/college/SYSTEM.md) · [Test evidence](docs/college/TESTS.md) · [Team](docs/college/TEAM.md) · [Handoff](HANDOFF.md)

![Dakka in Hebrew with Apple Maps showing Habima Square and Dizengoff Square](docs/college/screens/apple-landing-he.png)

[Open the offline presentation with iPhone MapKit](https://github.com/malkaaagbaria1-hash/Dakka/releases/download/college-2026-12-20/Dakka-College-iPhone-MapKit.html)

This static screenshot shows a real MapKit JS driving route between two public landmarks in Tel Aviv. The interactive demonstration runs offline with sample orders. Live directions require a connection.

### Native iPhone route preview

| Hebrew | English |
| --- | --- |
| <img src="docs/college/screens/ios-mapkit-large.png" width="315" alt="Hebrew Apple Maps route preview in Dakka"> | <img src="docs/college/screens/ios-mapkit-large-en.png" width="315" alt="English Apple Maps route preview in Dakka"> |

Static iPhone 17 Pro Max simulator captures with original RGB pixels from the staging app on 20 December 2026. Apple MapKit calculated the 1.4 km driving route from Habima Square to Dizengoff Square. The simulator opened the native preview through Capacitor using public coordinates. This test did not use a real courier or verify device GPS.

## Start here

A restaurant needs to send an order across town. It can dispatch a rider from its contractor's fleet or publish a job for independent couriers. Dakka coordinates the price, assignment, handover, tracking and settlement in both cases. The interface starts in Hebrew, with English available from the language menu.

**For the lecturer** — [download the offline demonstration](https://github.com/malkaaagbaria1-hash/Dakka/releases/download/college-2026-12-20/Dakka-Presentation.html), save it locally and open it in Chrome. The demonstration uses sample data and works without signing in. If downloads are restricted, follow the [illustrated walkthrough](docs/college/PRESENTATION.md) directly on GitHub. Repository access requires an authorized GitHub account.

| Workspace | Main actions |
| --- | --- |
| [Manager](docs/college/screens/manager.png) | Configure branches, zones, pricing and shifts. Assign a rider and reconcile cash. |
| [Business](docs/college/screens/business.png) | Request delivery, view a quote, operate a kitchen and track orders. |
| [Driver](docs/college/screens/fleet.png) | Accept a fleet assignment, collect an order and verify delivery. |
| [Marketplace](docs/college/screens/market.png) | Independent couriers claim eligible public offers. |
| [Express](docs/college/screens/express.png) and [customer](docs/college/screens/customer.png) | Browse a merchant menu or request a delivery. |
| [Administration](docs/college/screens/admin.png) | Approve applicants, review organizations and handle support requests. |

These are role-specific web experiences in a shared platform. The iOS and Android projects package the web client and add native capabilities.

## Run the current application

Use Node.js 24 or later. Open a terminal at the repository root. The local sample server runs without cloud credentials or a production database.

```sh
cd commercial
node local/server.cjs
```

Open the local address printed by the server (normally http://127.0.0.1:4188). Choose a sample role. Stop with Ctrl+C. For a fully offline single-browser demo use [Dakka-Presentation.html](commercial/Dakka-Presentation.html) from a downloaded copy. The offline file cannot synchronize separate devices.

For automated checks, install Google Chrome and run the following from **commercial**. The test suites use isolated data and local ports.

```sh
npm ci
npm test
npm run test:providers
```

## Where the code lives

| Directory | Purpose |
| --- | --- |
| [commercial/operations](commercial/operations) | HTML, CSS and JavaScript for the role dashboards, maps, public menu, tracking and policies |
| [commercial/functions](commercial/functions) | Shared order transitions, pricing and business rules |
| [commercial/local](commercial/local) | Node.js HTTP API, SQLite storage, session handling, notifications and provider adapters |
| [commercial/mobile](commercial/mobile) | Capacitor shells, [Android](commercial/mobile/android), [iOS](commercial/mobile/ios) and release checks |
| [commercial/tests](commercial/tests) | Business scenarios, tenant isolation and Playwright browser checks |
| [commercial/deploy](commercial/deploy) and [codemagic.yaml](codemagic.yaml) | Deployment tools and manual mobile workflows |
| [public](public), [Dakka-admin](Dakka-admin), [functions](functions), [tests](tests) | Original Firebase application, administrator view, cloud functions and emulator tests |

The original Firebase project has a separate data model. Run its tests from the repository root with `npm ci`, `npm test` and `node tests/hosting-config.cjs`. See [Firebase Spark](docs/SPARK.md), [original proposal](docs/01-proposal.md), [requirements](docs/03-requirements.md) and [design](docs/04-design.md). The earlier README remains in [Git history](https://github.com/malkaaagbaria1-hash/Dakka/blob/70a27b3/README.md).

## Release boundary

This private academic release contains source and a synthetic demonstration. No production database, mobile signing material or installable binaries belong in the release. [Verification notes](docs/college/TESTS.md) distinguish local, hosted and device checks. Keep live payment, store publication and production administration separate from the classroom exercise.
