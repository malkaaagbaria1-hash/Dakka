# Legal review checklist (for an Israeli lawyer, before commercial launch)

## Review changes for draft 3

Review menu photos and complaints, hiding and restoration, signature and photo access by staff, one-time buyer GPS, courier tracking, direct cash tips, merchant cash reconciliation and the lead inbox. Specify retention for rejected invitations, contact requests, consents, evidence and backups. Confirm contractor identity checks and replacement or appeal procedures. Review the on-screen wording and the mobile privacy disclosures together. This document does not certify compliance.

* Review both language versions of all ten pages together. The operator, fees, SLA, dispute venue, cancellation rights, response commitments and insurance terms still require approval. Check applicability to independent merchants and fleet-managed accounts separately.
* Pickup and kiosks now have counter payment, coupons, merchant confirmation, kitchen stations and a session receipt. Review seller contact, allergen disclosures, pricing including tax, cancellation before and after preparation, and shared-device privacy. Disable publication for public use until reviewed.
* Profile deletion blocks access. Addresses, notes, phones, chats, branch details, POS history, consent and billing records may persist. Define redaction by category, backup expiry, restore procedures, deletion of restored profiles and the handling of active teams. Do not promise complete anonymization. Verify support mail before publishing.
* Compare server rotation (14 days) with local rotation (30 copies). Confirm actual processor locations and access permissions. Record the approved document versions, rules for re-consent and evidence for invitees, staff and pickup guests. Verify the accuracy of all map, location, chat, payment and notification disclosures on devices.

All public legal pages are **drafts** and say so on the page. Source: `local/build-legal.cjs` (edit there, then run `node local/build-legal.cjs`). Pages: terms, privacy, business-terms, courier-terms, fleet-terms, location, cookies, cancellation, account-deletion (plus help, which is not a legal document).
The consents table records signup and background location requests. Pickup tickets record their own draft identifier. Review the actual document set per role, including invitees. Update the version in the server, order logic and page generator together. Require a separate decision about renewed acceptance for existing accounts.

## Placeholders to fill (marked with [brackets] on the pages)
1. Operating entity: company/business name, ח.פ./ע.מ., registered address.
2. Jurisdiction city (terms).
3. Data protection contact person (privacy). Check whether a DPO is required after Amendment 13 to the Privacy Protection Law, in force since August 2025.
4. Fees: platform commission %, monthly plans, cancellation fee after a courier is assigned, payment dates for couriers, who issues invoices (business-terms, courier-terms, fleet-terms, cancellation).
5. Liability for damage, loss and delay; compensation cap; complaint process (business-terms).
6. SLA and response times (fleet-terms).

## Points that need a lawyer's judgement
- **Courier classification (highest risk).** Independent contractor vs employee under Israeli labour law and case law on platform couriers. Check the control indicators: Dakka shows prices, can suspend couriers, and assigns orders automatically.
- **Liability cap and "as is" clause.** Check enforceability against consumers under the Standard Contracts Law, 5743-1982 (unfair terms).
- **Cancellations/refunds.** Consumer Protection Law, 5741-1981, section 14C (distance transactions). Does it apply to B2B delivery fees and monthly plans? Pro-rata refunds.
- **Privacy.** Database registration duty, if still applicable after Amendment 13. Data Security Regulations, 2017: security level and documentation for the hosting setup. Processor agreement (fleet-terms) with delivery companies as controllers. Data retention periods (7 years for tax records).
- **Cross-border transfer.** Apple Maps, APNs and Grow may process data outside Israel. Check the Privacy Protection (Transfer of Data to Databases Abroad) Regulations.
- **Location.** Separate explicit consent for background location; adequate notice for couriers.
- **Cookies.** Confirm that strictly-necessary storage only needs no banner in Israel and the EU (if EU users are relevant).
- **Alcohol delivery.** Licensing and age-verification obligations.
- **Electronic acceptance.** Is the checkbox + logged consent sufficient? Should the documents be emailed or downloadable?
- **Payments.** Grow's merchant agreement. If Dakka collects on behalf of couriers or businesses, check payment-services/financial-regulation implications (Payment Services Law, 2023) and whether a marketplace/aggregator model is needed.
- **Tax.** VAT on platform fees; invoicing duty (Invoices Israel / allocation number requirements for invoices above the threshold).
