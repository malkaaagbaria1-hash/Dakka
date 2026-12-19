# Verification record · 19 December 2026

[Requirements](SYSTEM.md) · [Walkthrough](PRESENTATION.md)

## Local candidate RC22.3

The extracted candidate passed `npm test` and `npm run test:providers` in the commercial directory. The observations below are specific to the test runs. Timings are individual measurements.

| Requirement | Evidence | Result |
| --- | --- | --- |
| R1, R2 | [Six Chrome sessions](../../commercial/tests/presentation.cjs) | Two deliveries completed with PIN and settlement. Fleet offer and delivered updates took 94 and 70 ms locally. Market updates took 45 and 53 ms. |
| R3 | [Tracking](../../commercial/tests/tracking-browser.cjs) | Transient failure recovery, removal of stale locations and revocation passed. |
| R4 | [Business rules](../../commercial/tests/isolation.cjs) and [HTTP](../../commercial/tests/isolation-http.cjs) | 5,040 direct and 1,232 HTTP checks found no unauthorized access in the tested matrix. |
| R5 | [Contractor scenarios](../../commercial/tests/contractor.cjs) | Pricing, disputes, tip isolation, merchant handoff and shift close passed locally. |
| R6 | [Order policy](../../commercial/tests/pos-sequence.cjs) and [restart drill](../../commercial/tests/pos-recovery.cjs) | Pending status updates remained ordered across five processes. A changed destination received no historical updates. |
| R7 | [Offline walkthrough](../../commercial/tests/morning-browser.cjs) and classroom capture | Chrome completed fleet and market deliveries with networking disabled. The manager saw only its own delivery. |
| UI | [Screens](../../commercial/tests/screens.cjs) and [controls](../../commercial/tests/buttons.cjs) | 68 states, 353 label entries and 52 button clicks checked. |

## Remote staging

The isolated RC22.3 host passed [online checks](../../commercial/tests/online.cjs) using synthetic accounts. HTTPS redirection, HSTS, CSP, invitation reuse, driver GPS messages, tracking link rotation, PIN validation, scheduled orders and tenant isolation passed. Apple routing returned 1,881 m and a 14-minute estimate for the test route. Thirty concurrent dashboard requests completed in 276 ms in this run. Push delivery was disabled on staging.

## Mobile and external dependencies

- iOS simulator login passed. Codemagic exported a signed iOS 1.0 (8) candidate and checked its distribution profile and push entitlement. This does not establish Apple processing or delivery to a phone.
- Android 1.0.13 APK and bundle signatures matched. The APK and generated device splits installed on Android 16 emulation. The separate test app resumed in English and returned to Hebrew.
- Grow payment and refund responses, Telegram orders, POS messages and notification providers used controlled fixtures. No money moved. Tabit partner access, approved invoicing, physical printer checks and legal review remain open.

## Repeat safely

Use the commands in the [README](../../README.md). The isolated recovery drill can also be run with `node --test tests/pos-recovery.cjs` from the commercial folder. Do not point automated tests at a live merchant or production database.


## 20 December 2026

The public page preview used the staging origin with local UI changes in Chrome. Apple served the map tiles and driving directions. The Hebrew desktop and English mobile layouts each showed two markers and one road overlay. These are browser captures. Native iPhone and Android testing remains separate.

The updated offline review passed all nine slides and two delivery flows in Chrome with networking disabled.
