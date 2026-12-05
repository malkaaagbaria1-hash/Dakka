# Dakka V2 – merged review candidate

Based on main commit 677ba825f57b2c0613e5a8413e495411db1a4ed1 and previous V2 archive. The sole content difference from the earlier main archive was firestore.rules (two verified admin emails). Both existing admins are retained; no additional admins are granted. Both admin pages now use the same list and require verified Google sign-in, and Firestore enforces the restriction and checks blocked status. Custom claims are not used by this candidate. Open PRs #23, #27 and #28 are not included unless already present in the downloaded main. Review their diffs separately before merging.

V2 order, blocked-user, contact, report, timestamp, live-location and HTTP header changes retained. Debug log excluded. Functions retained but do not deploy them on Spark. Dependency audit issues previously observed on the workstation remain unresolved; no dependency upgrade is claimed.

Before production: run npm ci, npm test, npm run test:rules and local browser tests using mock accounts only. Coordinate with project owner; verify backup, legacy data migration, current deployed Firestore rules and impact on other sites sharing the same project. Do not publish until approved. Upload as a separate branch/PR, not directly to main. Do not upload node_modules, local credentials or debug logs.
