# Retention preparation results — 2026-12-06

**Actual erasure: BLOCKED — OWNER POLICY REQUIRED.** All seven proposed classifications remain PENDING OWNER APPROVAL. The owner explicitly authorized inventory, dependency analysis, a configurable design without destructive execution, preservation tests and this register update; no retention duration, exception or account-closure execution is approved.

## Recovered baseline

Work continues in `Strength Studio Master Integration`, branch `codex/master-integration-release-20261205`, from reporting commit `d65df267329f3075d4a3149968ed9997e9f86237`. Runtime/infrastructure source remains the previously qualified `43a3f15ddcf2a85363a4dcb6ae80db890c76c9cc`. GitHub recheck confirmed all five jobs in [run 47564744384](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47564744384) passed and all three native/security artifacts remain unexpired until 19 December 2026. All 15 open PRs #6–#20 still have their previously recorded heads/bases and draft state; no newer PR was found. Remote integration/main/S18 heads match the recorded baseline. Original S18 uncommitted diff SHA-256 remains `8ade909f30d81b0d4f9b015c74520a5ea4a684323decbacce739ac09fa9901a4`.

## Changes

- [Design and owner decision matrix](../privacy/RETENTION-DESIGN.md): authority/exception separation, future closure/revocation, field-specific retention/anonymization, immutable history, holds, bounded/idempotent processing and restore reconciliation. No processor, runtime route or scheduler is added.
- [Inventory](../privacy/DATA-INVENTORY.md) and [machine-readable map](../privacy/data-inventory.json): 71 SQL tables, 545 columns, 184 foreign keys plus logical/embedded links, files, backups, exports, logs, devices and integrations. Includes the four private commission tables and SQL relationships outside Prisma.
- [Proposed configuration](../privacy/retention-matrix.proposed.json) and [offline review](../../scripts/privacy/retention_review.py): no treatment or duration selected; no approval/execution mode; no DB/provider/account access. Always reports BLOCKED. A valid design-review exit code is not release readiness.
- Added six Python design tests and two SQL-backed metadata/preservation regressions. CI runs the design checks; the existing integration suite includes the two new database cases.
- Release/lifecycle registers explicitly preserve **BLOCKED — OWNER POLICY REQUIRED** and Admin's inability to override retention independently.

## Local verification

| Check | Result | Scope |
|---|---|---|
| Backend unit | PASS, 47/47 | Existing compiled runtime, unchanged from qualified source |
| Account-request PostgreSQL integration | PASS, 4/4 | Fresh disposable PostgreSQL 17, all 43 migrations; two existing and two new tests |
| Retention design | PASS, 6/6 | Pending defaults, no execution/authority bypass, missing data/dependencies, invalid dimensions and redacted CLI failure |
| Existing ops/release/build-retry helpers | PASS, 16/16 | 4 ops, 8 release, 4 retry tests; mocked 429 output is expected retry-test evidence |
| Inventory/live synthetic schema | PASS | Every table/column/FK matches; all FK delete actions RESTRICT/NO ACTION |
| Preservation | PASS | Original S18 diff unchanged; historical evidence source hashes and 585-test total consistent |

The populated regression seeds real payment/allocation/installment/manual-credit finance entries, a membership grant and verified attendance debit, private PDF dispute evidence, notification jobs, active auth records and a partial manual commission payment. It hashes every complete existing row of all 71 tables around each Client/Coach request/acknowledgement/retry. Existing rows remain byte-for-byte equivalent; only new request/acknowledgement/audit/idempotency rows are allowed. It verifies continued private evidence and commission isolation after acknowledgement. Fixture durations/amounts are synthetic and do not configure the studio.

Local pnpm's wrapper tried to reinstall modules and refused a non-TTY purge; no purge was allowed. Backend units ran successfully through the package's equivalent `node --test test/*.unit.test.cjs`. Docker/native toolchains were not available in the current shell; no local native rebuild or image qualification is claimed. Existing full 585-test/native CI evidence is distinguished above. Hosted qualification of this preparation commit is pending.

## Remaining work

Complete owner/designated-authority approval of field-specific retention/anchor/treatment/copy/hold/exception/authorization rules is required before a separately reviewed processor can be implemented and accepted. Approval is not an Admin acknowledgement or a JSON label. Until then, requests remain audited receipts; credentials and protected histories remain intact. Push remains unselected/disabled per the earlier explicit decision; provider commissioning, physical devices, store/signing assets, production security acceptance and authorized hosting work remain separate gates in the [acceptance register](ACCEPTANCE-REGISTER.md). No live host, protected PR state or store operation was performed.
