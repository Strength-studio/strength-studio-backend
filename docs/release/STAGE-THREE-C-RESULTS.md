# Stage Three C — manual commissions and personal Coach financial profiles

Implemented the updated commission decision across forward migrations, API, Dashboard/BFF, native Coach navigation and encrypted backup/restore. Historical exclusion statements are superseded by [manual-coach-commissions-v1.md](../policies/manual-coach-commissions-v1.md). Amounts, periods and Coach-visible notes are determined by Admin. There is no rate engine or external transfer integration. Staff and Clients remain denied; each Coach can only read their own records.

The sealed private schema stores immutable terms/payment/reversal history. Explicit narrow functions enforce current roles, ownership, reasoned Admin audit provenance, revision checks and overpayment limits. All money stays decimal strings/numeric. Replays acknowledge the same record IDs, later mutations cannot change the original result, and a reversal preserves the original payment. Client financial ledgers and entitlements are unchanged. Admin reference reads use current captured served-Coach participant verifications; collection summaries remain separate and no Coach earnings attribution is invented.

| Executed validation | Result |
|---|---|
| Backend compilation, Dashboard production build, OpenAPI | PASS;175 operations;41 forward migrations |
| Manual commission PostgreSQL/API cases | PASS;4/4, including cross-Coach isolation, denied roles/ACLs, exact-money partial/final payments, concurrency/revision, immutable retry, reversal/history, scoped event cursors and no Client-ledger mutation |
| Updated synthetic launch journeys | PASS;combined commission + launch suites7/7, including current verified-attendance reference and real SMTP fixture boundaries |
| Full Flutter suite / analysis | PASS;100/100;clean analysis;new own-profile EN/AR, read-only routing, foreground refresh and expiry clearing covered |
| Full Dashboard HTTP/Chrome suite | PASS;105/105, including real Admin form assignment, lost-response retry, partial/final payments and Coach-safe projections |
| Backup unit suite | PASS;14/14 |
| Encrypted populated staging restore | PASS;commission assignment, payments and reversal, exact derived totals/history and private runtime denial survived; sessions/tokens sanitized and delivery paused |
| Broad backend regression | Initial run338/339;one newly appended Staff fixture reused credentials invalidated by an earlier security test. Corrected with independent synthetic actors;entire Foundation suite109/109 passed. A complete final-source run is still required;focused reruns are not added to totals. |

No store signing/upload, provider selection, physical-device test, actual payment transfer, production database or VPS operation occurred. Next: finish account lifecycle/entry integration and the business acceptance register, then KVM1 and Android packages, followed by complete exact-source qualification. Mandatory push commissioning and physical/provider/store/host acceptance remain external release gates.

Hosted qualification at `9ad359fd93f3671fe7813d400de5233c745f7865`: [run47534892835](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47534892835) passed verify, c4-requalification, staging-assets and ios-compile (including archive). The mobile job correctly failed on four brace-style lint findings in the new test fixture. Corrected all four without changing assertions; full local Flutter analysis now has no issues and both EN/AR profile cases pass. A fresh exact-source hosted run is required; the failed mobile job is not relabeled as passed.

The corrected source `d6205b46c82fe5b3d75153e3b031fd33035bff62` subsequently passed all five jobs in [run47556307626](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47556307626), including Android debug/release, full mobile analysis/tests, iOS archive, complete verify, Compose and populated migration/restore. Later account-lifecycle changes require their own exact-source run.
