# Dakka | דקה | دقّة

A multilingual delivery platform connecting restaurants and independent couriers.

![Dakka logo](public/dakka-logo.svg)

**Status:** development / pre-release. [Live site](https://dakka-app.web.app/) (older deployed version); this repository contains an unreleased green redesign and security upgrade.

## Product
Restaurants create delivery requests; couriers discover nearby jobs and accept one; both parties can track progress and communicate. The PWA supports Arabic, Hebrew and English.

| Role | Capabilities implemented in the candidate |
|---|---|
| Restaurant | Create and manage own deliveries, tracking, chat, manual delivery confirmation, rating |
| Courier | Discover eligible jobs, accept, navigate, update status, earnings history |
| Admin | Dashboard, reports and account blocking |

Payments are manual via Bit; there is no integrated payment gateway. Spark edition: foreground notifications only; courier requests completion and the owning sender verifies delivery manually. Background push and hard deletion are disabled. Account roles are self-selected, not verified business identities.

## Architecture
```mermaid
flowchart TD
  R[Restaurant PWA] --> D[Firebase client adapter]
  C[Courier PWA] --> D
  D --> A[Firebase Authentication]
  D --> F[Cloud Firestore]
  F --- S[Security rules]
  D --> B[Cloud Functions]
  B --> F
  B --> N[Firebase Cloud Messaging]
```

## Repository layout
```text
public/        PWA, admin UI, Firebase adapter, assets
functions/     Server functions and migration script
tests/         Syntax and role-isolation tests
docs/          Proposal, requirements and design
.github/       Continuous integration
firestore.rules  Database access policy
firebase.json    Hosting and emulator configuration
UPGRADE.md       Migration and release requirements
```

## Local development (no billing required)
Use Node.js 20, Java and Firebase CLI. From the repository root:
```sh
npm install
npm test
firebase emulators:start --only hosting,auth,firestore --project demo-dakka
```
Open http://127.0.0.1:5000. Emulator UI: http://127.0.0.1:4000. Use test accounts only. This configuration does not start Functions; server-side confirmation and push are not validated. Do not use the standalone admin page for local testing because it can connect to the configured real project.

## Testing
```sh
npm install --save-dev @firebase/rules-unit-testing@3 firebase@10
firebase emulators:exec --only firestore --project demo-dakka "node tests/roles.cjs"
```
Syntax checks and role isolation passed on the developer's local machine on December 4, 2026. Full delivery integration, device notifications and production migration remain unverified. Dependency audit warnings require review; do not force major upgrades blindly.

## Deployment policy
Do not deploy this candidate to production as-is or deploy only its HTML. The upgraded client, rules and Functions are coupled. Production Functions require billing; the current project uses Spark. See [UPGRADE.md](UPGRADE.md) for backup, migration and release checks. A Spark-compatible version or a design-only port onto a verified production baseline is separate work.

## Documentation
- [Proposal](docs/01-proposal.md)
- [Requirements](docs/03-requirements.md)
- [System design](docs/04-design.md)
- [Original Hebrew overview](docs/README-he.md)
- [Release checklist](docs/RELEASE-CHECKLIST.md)

## Team
Developed collaboratively by the Dakka project team. Repository is private; no license or public redistribution permission is assumed.

See [Spark deployment notes](docs/SPARK.md) before any production deployment.
