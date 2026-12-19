# Dakka · 20 December 2026

[Project home](../../README.md) · [Screens](GALLERY.md) · [Technical evidence](TESTS.md)

[Open the offline Apple Maps edition](https://github.com/malkaaagbaria1-hash/Dakka/releases/download/college-2026-12-20/Dakka-College-Apple-Maps.html)

This static screenshot shows a real MapKit JS driving route between two public landmarks in Tel Aviv. The interactive demonstration runs offline with sample orders. Live directions require a connection.

![Dakka in Hebrew with Apple Maps showing Habima Square and Dizengoff Square](screens/apple-landing-he.png)

## 1 · The dispatch decision

A restaurant has a hot meal ready. Its usual courier may be busy. Can the restaurant use its own delivery company and still reach an independent courier when needed?

![Role selection](screens/start.png)

Open the [offline HTML](../../commercial/Dakka-Presentation.html) locally in Chrome. The GitHub file view shows the source. Download the file to run it. Use one browser tab and the same language throughout each order. Allow about five minutes for the following demonstration.

## 2 · Managed fleet

Choose **Business**, request a quote and confirm the sample order. Note the delivery PIN, then sign out. Choose **Driver • Fleet**, acknowledge the assignment, pick up the order and enter the PIN. Confirm collection and deliver.

![Business order entry](screens/business.png)

## 3 · Open marketplace

Choose **Customer**, request a quote, review the consent and confirm. Note the new PIN. Switch to **Driver • Market** and accept the offer. Pick up, confirm cash and complete delivery with the new PIN. Ask what should happen if another driver tries to accept it.

![An independent courier sees a job](screens/market.png)

## 4 · Who can see the delivery?

Switch to **Manager**. The contractor should see only its own completed delivery. Switch to English and show the settlement report. The independent job belongs outside this fleet.

![Manager report](screens/english.png)

## 5 · What happens during an outage?

A merchant may change its POS endpoint while a receipt is waiting. The server holds updates intended for the previous destination. In the [recovery test](../../commercial/tests/pos-recovery.cjs), a restored queue sends the receipt before cancellation and skips completed events on restart.

## 6 · Evidence and limits

Show [verification results](TESTS.md) and [contributions](TEAM.md). The offline demonstration uses synthetic data. Online routing, multi-session updates and role isolation were tested separately. Device push, real payments and store acceptance require separate validation.
