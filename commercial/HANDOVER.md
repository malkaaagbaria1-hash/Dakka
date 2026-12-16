# Dakka Commercial — HANDOVER FOR CODEX (16/12/2026, 23:00 Israel time)

This section is the entry point. Older sections further down are kept as history; where they disagree, this section and `RELEASE_READINESS.md` win.
**Rules from the owner:**
- Never rebuild from scratch and never delete working functions.
- Keep the design: black, green and purple. Hebrew is the default language and English the second; no Arabic in the UI.
- No secrets in Git, chat or ZIPs.
- Without the owner's explicit approval, do not:
  - change production, the published website, the original GitHub repo or Firebase (`rido-d38ec`);
  - make purchases;
  - submit to Apple or Google review.
- Test on staging first.

## 0. What this ZIP contains
- Full source: `functions/`, `local/`, `operations/`, `store/`, `mobile/` (Capacitor 7 iOS/Android projects, without `node_modules`/build outputs), `deploy/`, `tests/`, `ios-map/`, `.github/`, `codemagic.yaml`.
- Docs: `*.md` at the root.
- Database schema: `config/SCHEMA.sql`.
- Config templates: `config/env.example`, `config/secrets.example/`.
- **Excluded on purpose:**
  - `local/secrets/` (Apple .p8 keys, APNs, Android upload keystore, review-account passwords);
  - `mobile/android/app/google-services.json`;
  - databases, logs and `node_modules`;
  - `evidence/` (test evidence, signed builds, git checkout);
  - older ZIPs.
  - The owner holds these files. Templates show their format.

## 1. Start it (exact commands, Windows PowerShell or bash, Node ≥ 24)
```
npm install                      # only dev dependency: playwright-core (browser tests use installed Google Chrome)
npm start                        # demo/presentation mode, in-memory sample data, LAN QR (http://localhost:4188)
npm run pilot                    # real mode: SQLite in DAKKA_DATA_DIR (default ./data), real accounts, no simulation
npm run pilot:admin -- setup admin@your-domain.example        # first platform admin (prints a one-time password locally)
npm run pilot:admin -- add-manager "Company name" owner@example.com
npm test                         # full suite (≈25 min; needs Chrome)
npm run test:ui                  # quick browser render check
node tests/zones.cjs ; node tests/crew.cjs                    # fast server-logic suites for zones / contractor tools
npm run offline                  # builds the standalone presentation HTML
```
- Mobile:
  - `cd mobile && npm install && npx cap sync`, then open in Xcode or Android Studio.
  - The apps load `https://dakka.co.il` (`server.url`). They fall back to the sslip host via `mobile/www/index.html`.
- Server install and deploy: `deploy/README.md`, `deploy/install.sh`, `deploy/deploy.ps1`.
- Load test: `node deploy/loadtest.cjs <release dir> 3000`. It uses an isolated temporary instance with synthetic data only.

## 2. Architecture (one paragraph)
- **Business logic:** `functions/operations.js` `execute()`, plain Node 24 with no framework, so the business rules are in one file.
- **Storage:** `local/store.cjs` keeps JSON docs in SQLite with indexed tenant fields, serialized transactions, and an Apple road-routing probe outside the transaction.
- **HTTP server:** `local/server.cjs` handles:
  - `/api`, long-poll sync, static files;
  - `/mapkit-token`, `/track-data`, `/menu-img/<id>`;
  - POS webhooks at `/pos/<id>` and Grow notifications;
  - login throttling, CSP and HSTS.
- **Integrations:**
  - `local/apple.cjs`: MapKit JS JWT, geocoding, directions.
  - `local/notify.cjs`: Web Push, APNs, FCM.
  - `local/pos.cjs`: HMAC-signed inbound orders and outbound status callbacks with retry.
  - `local/grow.cjs`: card payments.
- **Web app:** `operations/` (Hebrew/English PWA).
  - `app.js`: main screens.
  - `zones.js`: Apple Maps zone editor.
  - `crew.js`: contractor money and time tools.
  - `signature.js`: proof-of-delivery signature pad.
  - `apple.js`: live maps.
  - `fleet-map.js`, `pickup.js` (public ordering page), `lang.js` (labels: key|ar|he|en; the ar column is unused in the UI).
- **Native shells:** `mobile/` (Capacitor 7) with the native `ShiftLocation` background-GPS plugin in Swift and Java.

## 3. Environments (state at handover)
| | Where | Version |
|---|---|---|
| Production | VPS `188.191.147.129`, `/opt/dakka/current`, port 4188, https://dakka.co.il (backup host https://188-191-147-129.sslip.io) | release **20261216-183406**: live Apple maps, zone editor, time-of-day pricing, bonuses/deductions, signature proof, cash held, attendance |
| Staging | same VPS, `/opt/dakka-stage/current`, port 4190, https://staging-188-191-147-129.sslip.io, separate data `/var/lib/dakka-stage` | **rc17-173c40a9** (deployed by Codex after r20261216-2056): stop reordering, contractor-only shifts, per-restaurant price cap / free km, courier performance, menu photos and hours, plus Codex's release-candidate fixes |
| Working source (this ZIP) | — | newer than both: includes Codex's evening release-candidate fixes (see `RELEASE_READINESS.md`) |
| GitHub `commercial/` on `main` | — | commit `d44b87e` (older than this ZIP; do not copy it over this source) |
| iOS | TestFlight build 7 works on the owner's iPhone (login, full map) | not submitted for review |
| Android | 1.0.10 (code 10), signed APK/AAB built by Codex (hashes in `RELEASE_READINESS.md`) | Google Play account ($25) not bought yet |

## 4. Completed and actually tested
Details and evidence:
- `FEATURE-PARITY.md`: per-function status;
- `COMPETITOR-AUDIT.md`: comparison with DelivApp and Sendi, in Arabic, with statuses;
- `MAPS-AUDIT.md`;
- `LOADTEST.md`;
- `RELEASE_READINESS.md`.

**Highlights:**
- **Delivery zones on Apple Maps:**
  - circle and polygon zones, drawn by tapping the map;
  - edit or delete; delete is refused while a courier is on shift there;
  - color, label, price per zone, restaurant and courier links;
  - automatic drop-off zone from the customer's address;
  - outside coverage: warn or block;
  - "my location" button;
  - couriers colored by status on the live map.
  - Tests: `tests/zones.cjs`, plus `tests/zones-ui.cjs` on staging with real Chrome and MapKit.
- **Contractor tools:**
  - time-of-day pricing in Israel time, including across midnight;
  - courier bonuses and deductions;
  - recipient signature proof, optional or required by company rule;
  - cash held by couriers until settlement;
  - attendance hours; courier performance (avg time, on-time %, rating);
  - manual stop order per courier (pickup before drop-off);
  - shifts only as scheduled (rule);
  - per-restaurant price cap and included km;
  - menu item photos and availability hours.
  - Tests: `tests/crew.cjs`, plus `tests/crew-ui.cjs` on staging. The latter expects staging accounts that are not included.
- **Load test** (isolated, synthetic data):
  - 3000 orders at 258 orders/s;
  - 600 full deliveries in 4 s;
  - 0 duplicate orders and 0 double-accepts;
  - production `/healthz` p95 2 ms during the test.
- **Live maps on production with the App Review demo company:**
  - GPS reaches the contractor screen in about 25 ms;
  - quotes use Apple road distance;
  - PIN delivery works.
- **Login:** tolerant of copy-pasted spaces; the password field has a "show" toggle.
  - `deploy/reset-contractor.ps1`: ASCII-only (PowerShell 5.1); resets the contractor password safely; verifies login through the real UI with `deploy/ui-login-check.cjs`.

## 5. Unfinished / needs the owner or an external party
- **Phone tests by the owner (not possible here):**
  - drawing zones with a finger on iPhone;
  - background GPS with the screen locked (iOS and Android);
  - push notifications with the app closed;
  - signature with a finger;
  - camera photo proof;
  - Waze and Google Maps buttons;
  - shift end stops location sharing.
- **External or paid, needs approval:**
  - Google Play developer account, then a closed test (12 testers, 14 days);
  - App Store review submission;
  - Grow card payments (sandbox, then live);
  - legal tax invoices (Green Invoice or iCount; never generate fake tax documents);
  - SMS provider;
  - Tabit, BeeComm and other POS partner APIs (the generic signed webhook and field mapping are ready);
  - external fleets (Wolt, Yango…);
  - lawyer review of the legal pages.
- **Not implemented:**
  - Telegram bot;
  - tips;
  - Bluetooth/Wi-Fi kitchen printer driver (browser print only);
  - sub-managers limited to one region.

## 6. Known issues / open checks
1. **Menu photo upload on staging:**
   - On 16/12 at ~20:50, an API call with a 100 KB image body returned `413 Too large`, even with the header `X-Dakka-Proof: 1`. The browser upload in `crew-ui.cjs` failed the same way ("thumbnail shown").
   - Small images (< 16 KB body) work.
   - Check the large-body path in `local/server.cjs` (`readBody`, `big`) and the proxy (Caddy) on the staging route before releasing menu photos.
   - Codex later restricted public images to published menus. Re-test after its changes.
2. **Production is behind staging and the working source.** Deploy only after `npm test` passes and the staging checks run (`node tests/online.cjs <staging url> <accounts file>`), with `dakka-backup` first.
3. In headless Chrome, MapKit sometimes ignores the first synthetic tap. The zone editor has a "set center / add point at map center" button as a fallback. Real finger taps on a phone are untested.
4. `tests/crew-ui.cjs`, `tests/zones-ui.cjs` and `tests/map-ui.cjs` need a staging manager account file and saved test accounts (kept outside the ZIP).
5. `lang.js`: some new labels have English text in the unused Arabic column. This has no UI effect.
6. The local DNS on the owner's router does not resolve dakka.co.il. Use the sslip host, or `--resolve` / Chrome `--host-resolver-rules` for tests.

## 7. Dependencies
- **Server:** Node ≥ 24 (built-in `node:sqlite`); no runtime npm dependencies.
- **Tests:** `playwright-core` 1.66 with installed Google Chrome.
- **Mobile:** Capacitor 7.6 with the geolocation and push-notifications plugins; Xcode 26+ for iOS; JDK 21 and Android SDK 35.
- **Server OS:** Ubuntu 24.04, Caddy, systemd, ufw, fail2ban (`deploy/install.sh`).
- **External services:**
  - Apple Maps Server API and MapKit JS (free tier 250k map views / 25k service calls per day);
  - APNs and FCM;
  - Grow (not live).

---

# Dakka Commercial — HANDOVER (state on 2026-12-16)

## Evening release continuation

Read RELEASE_READINESS.md first. It supersedes the historical status below. Work on the current source at the workspace root. The local integration checkout at d44b87e lacks later saved changes. Do not copy it over this directory. Preserve the separate tested college ZIP. Original GitHub, Firebase, live domain and production require new explicit authorization. Use only isolated staging for new tests. Keep signing files, invite links, review credentials, client configuration, snapshots, logs and databases out of Git.

## Latest continuation · 16 December 2026

Read RELEASE.md and the local report DELIVERY-20261216.md first. Earlier sections below are historical. The owner authorized adopting the commercial code in the original repository and preserving the existing Firebase deployment. Never commit keys, client configuration, databases, backup files or logs. The legacy presentation stays unchanged.

* The Git checkout used for integration is evidence/integration. The canonical source in GitHub is now commercial/ on main. Local development files remain at the workspace root. Do not use the older Desktop checkout to push without first synchronizing. The pre-change mirror and verified bundle are in Documents/Dakka-Backups/pre-commercial-20261216.
* Android signing backup is in Desktop/Dakka-Signing-Backup. Run deploy/verify-signing.ps1 from Windows PowerShell with the original Windows profile to check the DPAPI-protected recovery key and archive. The optional RestoreTo parameter requires a new empty destination path that does not yet exist. For portability make another encrypted copy with deploy/android-key-backup.ps1 and an owner-held password.
* The new iOS workflow is manual and simulator-only. No Apple signing material goes to GitHub. Use mobile/build-ios.sh locally on a trusted Mac with Xcode. The old GitHub signing instructions below are obsolete.
* The production VPS has not received this candidate. Isolate staging from the shared /opt/dakka/current before updating. No shared Firebase rules or databases were changed. Verify native location and notifications on real devices before opening access.

This file is the single entry point for anyone (a new chat, Codex, another developer) continuing the work.
**Never rebuild from scratch. Never delete existing functions. No secrets in this file, in git or in ZIPs.**

---

## 1. Where everything is

| What | Path |
|---|---|
| Working project (latest code) | `%USERPROFILE%\Claude Code\Dakka Final\Dakka` |
| Latest full ZIP (no secrets) | `%USERPROFILE%\Desktop\Dakka-Commercial-Latest.zip` |
| College presentation build, 17/12/2026 (DO NOT TOUCH) | `%USERPROFILE%\Desktop\Dakka-Presentation-2026-12-17.zip` |
| Original codebase from Codex (DO NOT TOUCH) | `%USERPROFILE%\Desktop\Dakka-Latest.zip`, `...\Dakka Final\Dakka-BACKUP-original.zip` |
| Earlier commercial builds (kept) | `Desktop\Dakka-Commercial-2026-12-16.zip`, `Desktop\Dakka-Commercial-2026-12-16-v2.zip` |
| Original GitHub/Firebase repo (READ ONLY) | `%USERPROFILE%\Desktop\Dakka-repo` → site `dakka-app.web.app` |
| Secrets (local only, git-ignored, excluded from ZIPs) | `Dakka\local\secrets\` (`apple.json`, `AuthKey_<KeyID>.p8`) |
| SSH deploy key for the server (local only) | `%USERPROFILE%\.ssh\dakka_ed25519`; host alias `dakka` in `%USERPROFILE%\.ssh\config` |

Forbidden, as the owner set them:
- Modifying `dakka-app.web.app`, the original GitHub repo, the shared Firestore rules/data in Firebase project `rido-d38ec`, the three old Hosting sites, or the presentation build.
- Buying anything without the owner's approval.
- Presenting simulated features as real.
- Any Arabic text in the UI or images. Hebrew is the default, English the second language.
- Opening the system to real customers before the security, permission and sync tests pass **on the production server**.

---

## 2. Architecture (short)

- **Node.js ≥ 24**, no framework. Run with `npm start` (sample/demo), `npm run pilot` (real accounts), `npm test`.
- `functions/operations.js`: **all business logic** in `execute(db,user,data,now)`.
  - Shared by the server and by the offline build (`local/build-show.cjs` inlines it).
- `local/server.cjs`: HTTP server — static files, `/api`, long-poll sync, POS webhooks, tracking, MapKit token, push.
  - Modes:
    - **sample**: in memory, demo accounts `*@example.test`, password `Dakka-Show-24`, simulated movement.
    - **pilot** (`--pilot`): SQLite in `DAKKA_DATA_DIR`, scrypt passwords, invites, no simulation.
- `local/store.cjs`: SQLite `docs(c,k,v)` JSON store plus transactions; an optional `router` gives real road distance.
- `local/sessions.cjs` (hashed tokens, shift-scoped `gps_` tokens), `local/changes.cjs` (real-time long-poll hub).
- `local/apple.cjs`: MapKit JS JWT (ES256), Maps Server API (token, geocode, **directions** for road distance and ETA).
- `local/pos.cjs`: POS connector — signed webhooks, dedupe, outbox with retry, providers, status callbacks, cancel/status.
- `local/notify.cjs`: Web Push (VAPID + aes128gcm), APNs (HTTP/2), FCM v1.
- `local/pilot-admin.cjs`: CLI with `setup`, `add-manager`, `reset`, `backup`, `list`.
- `operations/`: the web app (PWA): `app.js`, `apple.js`, `pos.js`, `track.html/js`, `sw.js`, styles, icons.
- `mobile/`: Capacitor 7 iOS + Android shells (`server.url`), native `ShiftLocation` plugin (Swift + Java), icons, permissions.
- `deploy/`:
  - `install.sh`: Ubuntu 24.04 — Node 24, Caddy HTTPS, systemd, ufw, fail2ban, backups.
  - `deploy.ps1`: test → upload → activate → health check → rollback.
  - `copy-key.ps1`, `pull-backup.ps1`.
- `tests/`: the original suites plus `commercial.cjs` (19 checks) and `notify.cjs` (5 checks).

---

## 3. Done and tested (actually run)

| Area | Function | Evidence |
|---|---|---|
| Design | New logo/icon (pin + clock + speed), black/green/purple, Hebrew default, English, no Arabic in UI or images, new code-built hero | 68 screen states, 0 failures |
| Contractor (fleet manager) | Company, zones, schedule, wages, couriers, invites (single-use links), auto/manual dispatch, **max jobs per courier 1–4**, settlements, CSV/print, reports | controls / commercial tests |
| Restaurant | Branches, manual orders, delivery controls, receipts, tracking link for the customer, **POS page "חיבור לקופה"** | tests |
| Courier | Shifts, accept/decline, PIN proof of delivery, earnings, open market, live GPS, background GPS token (shift-only) | tests + LAN test |
| Open market | Market orders to independent couriers in the zone; accept; settlement | tests |
| Real-time sync | Long-poll hub between PC and phones; offline resync | `npm run test:lan` 6/6 |
| Apple Maps (**live with the real key**) | Interactive MapKit JS map with couriers; address search/geocode in Hebrew; **road distance and ETA from Apple Directions** used in pricing (`distanceSource:"road"`); Apple Maps navigation links; public tracking page | Live tests on 2026-12-16: geocode of Ra'anana/Tel Aviv addresses OK; directions Ra'anana→Tel Aviv 21.8 km/33 min; quote 21.3 km road; map rendered in browser |
| POS | Generic signed webhook (HMAC-SHA256, 5-min replay window), dedupe by externalId, 422 on incomplete data, auto-dispatch, status callbacks with retrying outbox, **cancel + status by externalId**, sync/error log, multiple connections/branches, clearly labeled simulator | commercial.cjs |
| Notifications | Web Push (real, no account needed), APNs and FCM senders (need keys) | notify.cjs 5/5 (incl. end-to-end) |
| Security | scrypt passwords, login throttling (real client IP behind the proxy), tenant isolation, session revocation on password change, signed tracking links without PII, Origin checks, security headers/HSTS | commercial.cjs |
| Persistence/backup | SQLite WAL, restart persistence, consistent `VACUUM INTO` backup | commercial.cjs |
| Mobile apps | Capacitor projects, native background location plugin, push, icons/splash, permission texts he/en | **Not compiled** (needs Mac/Xcode and Android Studio); server side tested |
| Server tooling | install.sh, deploy.ps1 with rollback, daily backup timer, off-server backup pull | Written; `bash -n` OK; **first real run pending** |

Last full results (2026-12-16, after the Apple key was added):
- `npm test`: all suites PASS, including the controls suite (68 screen states, 243 labels, 0 failures).
- `commercial.cjs`: 19/19.
- `notify.cjs`: 5/5.
- LAN sync: 6/6.
- Offline build smoke: OK.

---

## 4. Accounts and settings (no secrets here)

**Kamatera VPS**
- Server name **Dakka-Commercial**, IP **188.191.147.129**, location Tel Aviv (IL-TA).
- Ubuntu 24.04, 1 vCPU burstable, 2 GB RAM, 20 GB NVMe.
- Login: root password is with the owner only. A deploy key is being installed via `deploy\copy-key.ps1`; after that, `ssh dakka` works without a password.
- Login: SSH **key only** (password login disabled on the server). Alias `ssh dakka`. Emergency access: Kamatera web console.
- Live URLs: production https://188-191-147-129.sslip.io, staging https://staging-188-191-147-129.sslip.io (free sslip.io DNS + Let's Encrypt).

**Apple Developer** (active)
- Team ID `T7FDJT5J7H`.
- Maps key ID `T3V239PMA2`.
- Maps ID `maps.com.dakka.commercial`.
- The `.p8` key is at `Dakka\local\secrets\AuthKey_T3V239PMA2.p8`. Its config is in `local\secrets\apple.json` (`teamId`, `keyId`, `keyFile`, `mapsId`).
- On the server: `/etc/dakka/secrets/`, uploaded with `deploy.ps1 -Secrets`.
- Still to create:
  - APNs key (Keys → Apple Push Notifications service) → `local/secrets/apns.json` `{"teamId","keyId","keyFile","bundleId":"app.dakka.delivery","production":false}`.
  - App ID `app.dakka.delivery` with Push Notifications.

**Firebase**
- Project `rido-d38ec`. New Hosting site **dakka-commercial** (dakka-commercial.web.app) was created by the owner.
- **Nothing has been deployed to Firebase.** The shared Firestore rules are permissive (any signed-in user can read orders), so commercial data lives **only** in the VPS SQLite database, never in the shared Firestore.
- Optional later: deploy only static files to the `dakka-commercial` site with an API base pointing at the VPS (needs CORS work in server.cjs). Never deploy rules or functions to `rido-d38ec`.

**Google Play** (not yet): $25 one-time. FCM needs a **new** Firebase project for production, not `rido-d38ec`.

---

## 5. Deploy steps (server)

All commands run from `%USERPROFILE%\Claude Code\Dakka Final\Dakka` in PowerShell.

**1. One time: install the deploy key.** The owner types the root password in their own terminal; it is never shown or stored.
```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\copy-key.ps1
```

**2. One time: install and deploy.**
```powershell
.\deploy\deploy.ps1 -Server dakka -Install -Domain 188-191-147-129.sslip.io -Email <owner email>
.\deploy\deploy.ps1 -Server dakka -Secrets
```

**3. First accounts, on the server.** Passwords are printed once and go to the owner only.
```bash
ssh dakka
cd /opt/dakka/current
sudo -u dakka env $(cat /etc/dakka/env | xargs) node local/pilot-admin.cjs setup <admin email>
sudo -u dakka env $(cat /etc/dakka/env | xargs) node local/pilot-admin.cjs add-manager "<contractor company>" <contractor email>
```

**4. Updates:**
```powershell
.\deploy\deploy.ps1 -Server dakka
```

**5. Off-server backups:**
```powershell
.\deploy\pull-backup.ps1
```
- Copies the newest server backup to `Documents\Dakka-Backups` (keeps 30).
- Register it as a daily Windows task, or also enable Kamatera's daily backup.

**6. Health and operations:**
- Health: `https://<host>/healthz`.
- Logs: `journalctl -u dakka -f`.
- Restore:
  1. `systemctl stop dakka`
  2. Copy the backup to `/var/lib/dakka/dakka.sqlite`
  3. `chown dakka:dakka` on the restored file
  4. `systemctl start dakka`

**7. Real domain later:** buy it, point an A record at the IP, then rerun step 2 with `-Domain app.<domain>`.

---

## 6. Remaining work (priority order)

1. **Production go-live checks:**
   - Run `deploy.ps1 -Install`.
   - Run the security/permission/sync tests against the public HTTPS URL (two phones + PC).
   - Verify HTTPS, firewall and the backup timer; set up the off-server backup task.
   - Only then invite the first real contractor.
2. **Delivery zones drawn on the Apple map** per restaurant (polygon editor + point-in-polygon in `quote`).
3. **Restaurant staff sub-permissions** (cashier/dispatcher roles under a business).
4. **Courier ↔ restaurant chat** per order.
5. **Scheduled orders** (future pickup time).
6. **External delivery companies** (hand-off to another fleet via API).
7. **Payments and invoices:** card clearing (Tranzila / PayMe / Cardcom — owner picks and opens a merchant account) and invoices (Caspit API, https://app.caspit.biz/apihelp).
8. **Real POS partners:** Tabit/BeeComm are partner-gated (request at https://www.tabit.cloud/integrations/integration-request/). Today any POS that can send a webhook works via the generic signed endpoint.
9. **Mobile builds:**
   - Compile iOS on a Mac (Xcode 16): TestFlight.
   - Compile Android in Android Studio: Internal testing.
   - Set `mobile/capacitor.config.json` `server.url` to the final HTTPS URL first.
10. Online ordering / digital menu, loyalty/coupons, kiosk, kitchen routing (DelivApp parity, later).
11. Store listings (screenshots, descriptions he/en), terms of use.

---

## 7. LIVE DEPLOYMENT (done 2026-12-16)

| Item | State |
|---|---|
| Production | **https://188-191-147-129.sslip.io** — pilot mode, SQLite `/var/lib/dakka/dakka.sqlite`, **no accounts yet** |
| Staging (test data only) | **https://staging-188-191-147-129.sslip.io** — service `dakka-staging`, port 4190, DB `/var/lib/dakka-staging`, env `/etc/dakka/staging.env`, POS simulator allowed, `noindex` |
| HTTPS | Caddy + Let's Encrypt (valid to Mar 2027, auto-renew); HTTP→HTTPS 308; HSTS; CSP |
| Server hardening | ufw (22/80/443 only), fail2ban, unattended-upgrades, SSH **key only** (`/etc/ssh/sshd_config.d/10-dakka.conf`), service runs as user `dakka` with systemd sandboxing |
| Apple Maps | Key uploaded to `/etc/dakka/secrets` (640 root:dakka); `/healthz` → `apple:true`; MapKit JS token, geocode, road routing live |
| Auto-start | Verified by a real reboot: dakka, dakka-staging, caddy, fail2ban, ufw, backup timer all came back |
| Backups | On server daily 03:15 (14 days) + before every deploy; **off-server**: Windows task "Dakka off-server backup" daily 09:00 → `Documents\Dakka-Backups` (keeps 30) |
| Deploy | `deploy.ps1 -Server dakka` (runs tests, uploads, health check, rollback). Activation script fixed for first install. |
| Proxy fix | Node `keepAliveTimeout` raised to 130 s — fixes 502 EOF on long-poll behind Caddy |

**Online tests** (`node tests/online.cjs https://staging-188-191-147-129.sslip.io <accounts-file>`; staging only) — 8/8 PASS over the internet:
- HTTPS/HSTS/redirect/CSP, and no download of secrets, the DB or server code.
- No anonymous API access; foreign Origin refused; demo accounts disabled; forged tracking/POS calls refused.
- Invites: single-use.
- Branch creation, courier shift and live GPS.
- Order priced by Apple road distance; real-time sync measured at **~25 ms** (contractor screen and courier phone).
- Tenant isolation and role checks.
- Full lifecycle: accept → arrive → pickup → customer tracking without PII → PIN + cash confirmation (wrong PIN refused).
- 30 concurrent dashboard loads in ~145 ms.

The staging test-account passwords exist only in a temporary local file and are not in the project. To create new ones:
```bash
ssh dakka
cd /opt/dakka/current
sudo -u dakka env $(cat /etc/dakka/staging.env | xargs) node local/pilot-admin.cjs add-manager "Name" x@staging.test
```

## 8. THE NEXT STEP (exactly)

1. The owner creates real accounts. They run this from PowerShell; passwords show only in that window:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\deploy\accounts.ps1
   ```
   - Choose 1 for the admin.
   - Choose 2 for the first contractor.
2. The owner logs in at https://188-191-147-129.sslip.io from the PC and from an iPhone and an Android phone:
   - On the phone, Safari → Share → Add to Home Screen (PWA). Then allow notifications.
   - In Team, the contractor creates invite links for one restaurant and one courier.
   - Run one real test delivery end to end.
3. Optional: buy a domain, add an A record to 188.191.147.129, then:
   - Change `DAKKA_PUBLIC_ORIGIN` in `/etc/dakka/env`.
   - Rerun `install.sh <domain>` (or edit the Caddyfile).
   - Set `mobile/capacitor.config.json` `server.url` to the domain.
4. Development continues with section 6, items 2–11.

## 9. Update — 2026-12-16 (afternoon)
- **Login error fixed:**
  - Cause: the UI had no messages for `Login` (wrong email/password) or `Too many attempts`, so it showed the generic "לא ניתן להשלים את הבקשה". It now shows clear he/en messages.
  - Generated passwords are now unambiguous: `Dk xxxx-xxxx-xxxx 7` with no I/l/1/O/0.
  - `deploy/accounts.ps1` verifies the new password with a real login on the live server; only OK/FAILED goes to `%TEMP%\dakka-login-check.txt`.
- **SSH:** password login is disabled by design. `copy-key.ps1` now detects the working key and stops. Use `ssh dakka`.
- **APNs:**
  - Key `L989JS5C42` (Sandbox & Production) is in `local/secrets/apns.json` and on the server; `/healthz` shows `apns:true`.
  - Verified against Apple: the signature is accepted. Apple answers `TopicDisallowed` until App ID **app.dakka.delivery** is registered with Push Notifications (owner step).
  - The sender tries production first and falls back to sandbox for Xcode builds.
- **New public homepage** (`operations/site.js`, styles at the end of `stage.css`), pilot mode only:
  - Sections: audiences (contractor / restaurant / courier), live board, modules, POS + payments, apps, steps, FAQ, contact form, footer.
  - No invented customers, logos, statistics or testimonials. Card payments and store apps are labelled "soon".
- **Contact form:** `contactRequest` API, throttled and validated, stored in the `leads` table. List with `node local/pilot-admin.cjs leads`.
- **Online tests** rerun after deploy: 8/8 PASS on staging.

**External status (owner):**
- Tabit: contacted.
- Grow (card payments): application submitted; docs at https://grow-il.readme.io.
- Google Play: registering (D-U-N-S check).

**Next development:**
1. Grow payment integration (sandbox keys from Grow → `local/secrets/grow.json`).
2. Pilot self-signup for **independent restaurants and independent couriers** (open market). Today, pilot accounts come only from contractor invites.
3. An online test for the open-market flow.
4. Delivery zones on the map, staff permissions, chat, scheduled orders.

## 10. Update — 2026-12-16 (evening): open market, chat, scheduled orders, Grow
- **Self sign-up** (`signupPublic`, pilot) for **independent restaurants/businesses and independent couriers**:
  - Phone, terms consent and a strong password are required.
  - The account is created with a `pending` doc: it can sign in but only sees the "awaiting approval" screen.
  - The admin sees the contact details under "בקשות הצטרפות לאישור" → `approve` or `block` (reject). Managers cannot self-register.
- **Open market:** independent businesses order with consent; independent couriers in the same zone get the offer live and accept. Market zones are matched by name, so both sides must type the same city name.
- **Order chat:** `chat` action plus messages on each order in `board`. Parties: owner, assigned courier, managers of the order's company. Live via long-poll, with push notification "הודעה חדשה בהזמנה".
- **Scheduled orders:**
  - `scheduleAt` 30 min–7 days ahead → status `scheduled`, hidden from dispatch and the market.
  - The server's `dispatchLoop` (every 5 s, **now also in production**) releases the order ~prep+20 min before pickup; then auto-dispatch / market notification runs.
  - Cancellable while scheduled.
- **Production dispatch loop:** before this, re-offering unanswered fleet jobs ran only in demo mode. It now runs in pilot too.
- **Grow card payments** (`local/grow.cjs`). Flow:
  1. The business presses "תשלום בכרטיס אשראי (Grow)" on a delivered, unpaid order.
  2. `createPaymentProcess` → redirect to Grow.
  3. Grow posts to `/pay/grow/notify`. The notification is **not trusted**: the server calls `getPaymentProcessInfo` with the stored processId/processToken and requires statusCode 2 and an exact sum.
  4. The order gets a receipt (`grow:<transactionId>`), then `approveTransaction` is sent.

  Config: `local/secrets/grow.json` → `{"userId":"…","pageCode":"…","sandbox":true}`, uploaded with `deploy.ps1 -Secrets`. **Not enabled yet:** no Grow credentials. The response shape of `getPaymentProcessInfo` is undocumented, so the parser accepts the common shapes; **validate in the Grow sandbox before production**.
- **Tests:**
  - `tests/features.cjs`: 5/5, with a fake Grow server; part of `npm test`.
  - `tests/online.cjs`: 10/10 on staging over the internet, now including self sign-up → approval → open market → chat → PIN delivery and a scheduled order.

## 11. Official domain dakka.co.il and Apple push — 2026-12-16
- **Domain:** registered at ISOC on 16-12-2026, valid until 16-12-2027. Its nameservers at the registry are `park1/park2.livedns.co.il` (parking).
  - Checked 13:45 UTC: the .il registry still returns NXDOMAIN, and LiveDNS servers REFUSE queries, so the A records are not published yet.
- **Server is ready and activates itself:**
  - `DAKKA_PUBLIC_ORIGIN=https://dakka.co.il,https://188-191-147-129.sslip.io`. Several origins are now supported and the sslip.io link stays as a backup. Backup of the old env: `/etc/dakka/env.before-domain`.
  - The `dakka-domain.timer` runs every 5 minutes, calling `/usr/local/bin/dakka-domain-activate` (source: `deploy/domain-activate.sh`). Once both names resolve to 188.191.147.129 on 1.1.1.1 and 8.8.8.8, it adds `dakka.co.il` to Caddy and a 301 redirect `www → https://dakka.co.il`, then reloads Caddy (no downtime). Caddy issues and auto-renews the Let's Encrypt certificate; the timer turns itself off.
  - Log: `/var/log/dakka-domain.log`. Caddyfile backup: `/etc/caddy/Caddyfile.before-domain`.
- **APNs:** App ID `app.dakka.delivery` is now registered with Push. A live check with a fake token returns `BadDeviceToken` in production and sandbox, so **TopicDisallowed is resolved**.
- **iOS:** `DEVELOPMENT_TEAM=T7FDJT5J7H` with Automatic signing. Capacitor `server.url` = `https://dakka.co.il` (it was `app.dakka.co.il`). Building still needs a Mac (see mobile/README).

## 12. iOS ready for TestFlight — 2026-12-16
- App Store Connect record exists for `app.dakka.delivery`.
- Fixed: APNs token forwarding in AppDelegate (push never registered before), and the missing `WKAppBoundDomains` (blank app).
- Added: privacy manifest, the encryption flag, iPhone-only target.
- Cloud build: `.github/workflows/ios-testflight.yml` (macOS runner, automatic signing via an App Store Connect API key, upload marked internal-only). Steps for the owner are in `mobile/README.md`.
- **Not compiled yet:** there is no Mac and no repository/API key yet. The first run of the workflow is the real compile test.

## 13. Commercial completion round — 2026-12-16 (evening)
New and tested:
- **Staff & permissions** (`staff`, `staff_invites`, `staff_log` tables in server.cjs):
  - contractor → **dispatcher** (board, dispatch, orders, shifts; no pricing, finance or invites)
  - restaurant → **cashier** (order, cancel, track, chat; no payments, branches, POS or reports)
  - Staff act on the owner's account through an allow-list, and every change is logged. Owner sees the list and last activity, and removes staff instantly (sessions revoked, login blocked).
- **POS:** independent restaurants (no contractor) can connect a POS; orders go to the open market, auto-approved up to `maxPrice` (default ₪50).
  - New provider `mapped` (custom JSON field mapping, incl. cancel mapping), ready for Tabit's schema without code. Tabit itself is still marked "partner access required".
- **Monitoring:** `dakka-monitor.timer` every 5 minutes, writing `/var/lib/dakka/monitor.json`. It checks services, Caddy, disk, memory, backup age, TLS days, fail2ban. Auto-restart after 2 failed health checks (tested by freezing staging). Results show under "מצב המערכת" in the admin panel.
- **Load test** `tests/load.cjs` (staging only): 300 dashboard loads/50 parallel p95 ≈ 0.4 s; 40 orders/10 parallel p95 ≈ 1.7 s; 100 live connections from 25 sessions all woken; 200 GPS updates p95 ≈ 0.06 s; 0 errors.
- **Legal (drafts):** `local/build-legal.cjs` → terms, privacy, business-terms, courier-terms, fleet-terms, location, cookies, cancellation, account-deletion, help (HE+EN).
  - Linked from the site footer, the signup forms (per role), and the app footer.
  - Consent is required and recorded (`consents` table, version `LEGAL_VERSION`).
  - Lawyer checklist: `LEGAL-REVIEW.md`. Store declarations: `mobile/STORE-PRIVACY.md`.
- **In-app account deletion** (`deleteAccount`, password required; refused while orders or a team are active). It erases personal data and keeps anonymous order records.
- **Android:** a signed APK + AAB were built on this PC (`mobile/build-android.sh`). The signing key is in `local/secrets/android`.
- Tests: npm test (screens 68/283 labels, commercial 19, notify 5, features 8). Online 10/10. Load test passed.
- **Domain** dakka.co.il is still delegated to LiveDNS parking NS, so neither the web records nor ImprovMX MX are published. The server activates itself once that's fixed.
