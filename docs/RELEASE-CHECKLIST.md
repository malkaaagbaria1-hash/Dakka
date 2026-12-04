# Release checklist

- [x] Syntax checks (local developer run, 2026-12-04)
- [x] Role isolation tests (local developer run, 2026-12-04)
- [x] Green design preview via local Hosting emulator
- [ ] Review dependency audit and resolve relevant vulnerabilities
- [ ] Decide Spark-compatible architecture or isolate design-only changes against the deployed baseline
- [ ] Test registration, verified accounts and full order lifecycle
- [ ] Test concurrent courier acceptance and private route access
- [ ] Test delivery confirmation, cancellation, chat and rating
- [ ] Test mobile devices and push behavior where supported
- [ ] Verify backup, migration and rollback procedure before changing production data
- [ ] Review admin authorization and account approval requirements
- [ ] Obtain team review before merging or deploying

No production release is authorized by this checklist. The current candidate requires Functions for important flows; local tests do not certify production security.
