# Stage Three A — session type configuration

Admin can create session types with descriptions, edit names/descriptions with an optimistic revision and mandatory audit reason, configure scheduled durations through Scheduling and minimum attendance durations through the existing versioned policy, and deactivate types without deleting history. Codes and modes remain stable identities; a different mode uses a new type. Previously verified attendance and issued terms retain their captured policy/terms. Initial studio minimum durations and charging settings remain pending configuration.

A forward migration adds description and revision fields, database mutation guards and narrowly scoped update privileges. Management reads include inactive history and distinguish unconfigured durations from zero. Non-Admin metadata writes are rejected server-side. Existing create-command idempotency digests remain compatible.

Validation: TypeScript compilation and Dashboard production build passed; three PostgreSQL tests passed (concurrent edit, stale revision, exact retry/audit, inactive history, denied roles and legacy create replay); ten Dashboard HTTP/Chrome tests passed, including actual form editing, a simulated lost acknowledgement, immutable retry and inactive history. These focused results are not added to the final full-suite total. OpenAPI regenerated. Hosted full qualification will run against the later exact release candidate.

Next: explicit, audited Staff delegation without activating previously dormant grants, then manual Admin commissions and own-Coach read-only financial profiles. No production, store, provider or physical-device operation performed.
