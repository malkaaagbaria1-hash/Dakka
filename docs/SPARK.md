# Spark edition (candidate)

No Cloud Functions deployment is required for the proposed frontend workflow. Foreground alerts use existing Firestore listeners; background push is unavailable. Courier requests delivery confirmation; only the owning restaurant can confirm after independently verifying delivery. This replaces automatic PIN verification, not equivalent proof of delivery. Hard deletion is disabled to avoid orphaned private data; use cancellation and controlled administrator maintenance. Existing Functions source is retained for future use.

## Local tests
Install test dependencies and run `npm test` and `firebase emulators:exec --only firestore --project demo-dakka "node tests/roles.cjs"`. Test both accounts through the full order workflow locally. Do not use production credentials.

## Production gate
Do not deploy yet. Existing production orders and account roles require review, verified backup, and privacy migration (see UPGRADE.md). Old clients and old data may be incompatible. Review legacy active deliveries, indexes, dependency warnings and admin workflow. Only after validation and coordinated maintenance use `firebase deploy --only firestore:rules,hosting --project rido-d38ec`. Never deploy Functions on Spark. The production data migration and emulator integration have not been validated for this candidate. Remove the previous preview channel if it is not needed; it uses production configuration.
