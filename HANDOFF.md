# Dakka handoff · 19 December 2026

[Classroom entry](README.md) · [Presentation](docs/college/PRESENTATION.md) · [Tests](docs/college/TESTS.md) · [Contributors](docs/college/TEAM.md)

## Baseline

Resume from the college release and its Git history. The commercial server corresponds to RC22.3, GitHub 4543327 and GitLab 7a0fd1f. The later academic changes add documentation, offline captures and legacy Firebase configuration hygiene. Keep the original Firebase web project separate from the commercial Node service.

## Verified

The offline classroom file ran without network requests. Local regression and provider suites passed. A separate staging service passed the online scenarios. An encrypted application backup was restored in isolation. The candidate and its predecessor booted on copied databases and all original table rows were retained in that drill. This was an application restore exercise, not a full cloud account recovery.

## Resume safely

1. Verify the current branch, active server release, remote health and most recent operator log before any deployment. Production state and credentials are intentionally excluded from this file.
2. Keep the previous release available. Preserve current user writes during rollback. Inspect pending merchant callbacks before changing destinations.
3. Inspect existing store records before submitting a build. Never repeat certificate provisioning or an upload blindly. Public store submission requires separate authorization.
4. Validate notification delivery and GPS with physical devices. Use a provider-approved sandbox for payment and partner work. Obtain legal review before onboarding.
5. For classroom access, use a private authorized account or a reviewed offline presentation. Do not grant repository write access as a substitute for read-only access.

The Git history predates these release checks. Previous commits include Firebase client configuration. The current web clients read configuration from Firebase Hosting at runtime. Never copy operator backups, signing files, test logs, account exports or production databases into this repository.
