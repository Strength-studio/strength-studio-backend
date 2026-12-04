# S18 continuation — launch candidate readiness

Date: 2026-12-04 (Africa/Cairo). Repository `Strength-studio/strength-studio-backend`; Draft [PR20](https://github.com/Strength-studio/strength-studio-backend/pull/20), branch `codex/s18-launch-candidate-readiness`, base E3 `072e9a6475ddc5502d6095d71c2cb42441875e45`. Starting head `61150237470517d3307828939f8ac470ddcfd873`. Final immutable head and exact CI run/job conclusions are recorded in PR20's qualification attestation after this report is committed; a Git file cannot contain its own resulting commit hash.

**Verdict: CONDITIONAL PASS as an engineering launch candidate, only after exact-head CI is green. Live deployment remains blocked by the owner/infrastructure/provider gates below.** No VPS, DNS, firewall, production environment/data, store or physical device was accessed. PRs16–19 and the E3 worktree/baseline remain unchanged. No merges occurred. Local databases and Docker qualification projects contain synthetic data only.

> Policy continuation: the owner subsequently supplied approved Attendance & Booking Policy v1. The O-09 decision blocker below is historical and is superseded by the [policy acceptance register](ATTENDANCE-BOOKING-POLICY-V1-ACCEPTANCE.md). Its configuration, provider and live acceptance gates remain explicit. Earlier test totals describe the pre-policy S18 base; final PR20 attestation records the updated candidate.

## Root cause and fix

The failed Foundation run `47327753828` (`verify` job145023197444) stopped at `Expected verification token in SMTP email body`. This was an implementation defect, not an incorrect requirement in `tokenFromSmtpBody()`.

`OnboardingService.email()` encrypts `{to,url,subject,text}` into an outbox row. `url` correctly targets `/verify-email#token=<single-use proof>`; recovery similarly targets `/reset-password#token=<proof>`. The worker decrypts and passes the complete envelope, but `SmtpEmailTransport.transport()` forwarded only subject/text. The resulting SMTP DATA contained bilingual instructions with no usable URL. The capture server correctly retained the actual SMTP message, and the helper correctly found no token.

The adapter now validates the exact configured HTTPS origin and expected verification/recovery path, appends the separate URL without moving the capability to a query/header/log, and emits76-column base64 MIME for Unicode and long links. Non-ASCII subjects use bounded folded RFC2047 words. The capture helper decodes the actual MIME DATA before extracting the same fragment token; it never reads the database proof or calls a fake verification adapter. A focused regression with explanatory text containing no token failed before the fix (4/5 unit tests passed) and passed after it. The real production-mode HTTP→encrypted outbox→worker→TCP SMTP→captured MIME→verification→password setup/login flow remains intact.

References: [MIME transfer encoding](https://www.rfc-editor.org/info/rfc2045/). These are local synthetic-provider tests, not evidence of the owner's external mailbox delivery.

## Further launch-critical corrections

- SMTP tests cover implicit TLS and STARTTLS with trusted local certificates, fresh EHLO after upgrade, and certificate rejection before any AUTH reaches an untrusted peer. The existing downgrade test fails closed when STARTTLS is absent; injection and redaction checks remain. Remote SMTP is never permitted to use the loopback plaintext exception.
- SMTP now has a fixed whole-message deadline of at most20s, below the30s outbox lease, rather than letting a trickling peer extend socket inactivity indefinitely. Responses are bounded; credentials/body/proofs/provider exception text remain out of logs. Accepted DATA is not retried merely because QUIT disconnects.
- Onboarding/recovery/notification retries retain stable outbox-derived Message-ID. The rejected451 and lost250-response tests use a real TCP peer. Failed attempts retain encrypted capability, back off and retry; accepted rows clear ciphertext and are not reclaimed. A lost250 can yield duplicate email, because SMTP is at-least-once: stable Message-ID does not enforce provider deduplication. The same one-use proof cannot verify an account twice.
- Worker stop prevents new claims while draining already leased work. A held SMTP250 acknowledgement proves shutdown waits and leaves the next job unclaimed. The container stop grace is120s, and database disconnection remains after the worker's module-destroy drain.
- Production readiness now reports `SMTP_CONFIGURED`, `OPERATOR_REPORTED` backup timestamp, `OPERATOR_AUTHORIZED` release flag, actual worker snapshot and an explicit evidence limit. The environment timestamp never populates `lastVerifiedProductionRestore` or a `VERIFIED` status. `/health/ready` checks the actual readiness function's final migration/tables, not just `SELECT1`.
- The original journey chain had never reached later fixtures: invalid `ONE_TO_ONE` mode, nonexistent Coach route, wrong notification method, assumptions about create-plan response, lifecycle response/revision and attendance204 contracts. Tests now use `INDIVIDUAL`, real typed endpoints and authoritative read models. Session/Time packages are created/published through APIs, purchases use the acceptance API with immutable retry, and schedules use Admin APIs. Only synthetic role fixtures and controlled passage-of-time setup use direct DB writes; these are disclosed below.
- Fresh production install now has a dedicated maintenance migrator image/service and an explicit audited first-Admin bootstrap. Bootstrap requires confirmation, private regular password file, exact/live local DB identity and a transaction lock. It creates no demo data and refuses any existing Admin or account reset. Runtime containers do not receive owner DB credentials.
- Production systemd start runs migrations and waits for health; unsafe partial reload was removed. Immutable release image tags support an explicit rollback plan. Let’s Encrypt mounts include the whole tree so live/archive symlinks work; qualification creates real symlinks. The Python backup wrapper replaces a shell command that interpolated passwords, URL-encodes credentials and passes them in environment only. Health checks fail on missing certificates/backup directory rather than reporting success with warnings.
- A second synthetic rehearsal now exercises `PRODUCTION_OPERATIONAL` backup scope itself: fresh DB/migrations, encrypted archive and retention MAC, sanitized restore to a new target,34 migrations/ACLs, live production-mode health and rejected pre-backup reset proof. It never reads customer data or an existing source schema.
- Added an isolated randomized Compose rehearsal in CI for migration, one-time bootstrap/replay refusal, TLS/BFF sign-in, backend restart and schema health. Four steady-state container memory ceilings total2752MiB; maintenance migrator+Postgres1792MiB with app services stopped. These are bounds, not actual KVM1 capacity measurements.

## Twelve-journey evidence map

The production-mode suite is one dependent12-journey chain, plus separate retry/shutdown and bootstrap tests. A single chain pass is not12 independent test cases. Full baseline regression suites remain required.

| Journey | Actual acceptance and database evidence | Limit |
|---|---|---|
| 1 Registration/verification | Admin publishes registration policy; real SMTP MIME proof is consumed through HTTP, password setup and sign-in succeed | Initial role fixtures are synthetic; no external recipient delivery claim |
| 2 Recovery | Real SMTP reset proof changes password, old session returns401, new password signs in | No provider bounce/spam-folder verification |
| 3 Session package/commercial acceptance | Catalog create/publish and purchase acceptance APIs; same key returns same purchase;3 initial units,750 allocated against1500 and750 remaining | No online acquiring/payment gateway: receipt methods are explicitly manual |
| 4 Time package | API publication/acceptance/explicit Admin activation; entitlement balance is null | Time-based access does not fabricate session credits |
| 5 Coach assignment | Admin assigns Client; assigned Coach sees clientId; another Coach does not | Coach mapping tested against real assignment API, not invented route |
| 6 Booking/attendance | Admin schedules/books/approves; Coach submits; balance stays3 before Admin verify and becomes2 after; Coach verify forbidden | Test backdates synthetic schedule/activation after booking to simulate elapsed time; it does not wait hours or prove real clock/device timing |
| 7 Lifecycle | Authoritative revision drives suspend/resume/extend/terminate; persisted termination and effective `TERMINATED` read model agree | Production outcome/deadline policy still needs explicit O-09 owner acceptance |
| 8 Financial integrity/refund |900 receipt,750 allocation,50 credit conversion,100 refund reservation, separate execution and evidence-backed resolution; same-key replay posts one100 payout | Records synthetic payout evidence; no real money is transferred |
| 9 Staff separation | PAYMENT_RECORD Staff can record; cannot verify/activate; Client/Coach cannot activate | Permissions are explicit server-side grants, not hidden UI alone |
| 10 Commission isolation | Coach/Staff/Client denied; Admin gets409 `WORKFLOW_NOT_ENABLED` | **Commission workflow is not implemented.** Owner must approve exclusion or define O-10 recipients/distribution and fund the separate implementation |
| 11 Client isolation | Another Client cannot read purchase/entitlement; scoped service APIs remain fenced | Single-studio Client isolation, not multi-studio tenancy certification |
| 12 Notifications/operations | Real SMTP notification plus persisted inbox, Admin export/download and currency evidence; readiness claims remain labeled | Configuration/SMTP acceptance cannot establish restore, host, release authorization or recipient delivery |

## Verification record

Local results:42 backend unit tests,260 PG17 integration tests,99 dashboard HTTP/Chrome tests and14 backup Python tests passed,0 failures/0 skipped in each full suite; populated16→34 upgrade passed. After the final MIME subject-folding hardening,42 units and focused S18 integration are rerun; hosted CI performs the entire exact-head requalification. Flutter/build totals come from hosted checks rather than claiming local device execution. Production-mode backup qualification is an additional gate, not an extra unit test.

Local environment: a freshly created loopback PostgreSQL17 cluster on55435, separate random `studio_*_test_*` clones and synthetic roles/accounts. Env file is private outside Git. No non-disposable DB was migrated. Docker is unavailable on this workstation, so the production Compose runtime, nginx and image checks run on hosted CI; script syntax/YAML were inspected locally. No actual Hostinger installation/restart/rollback is claimed.

Commands used (logs `/tmp/strength-s18-*` are supplementary transient evidence; final PR run links are authoritative):

```sh
node apps/backend/node_modules/typescript/bin/tsc -p apps/backend/tsconfig.json
node --test apps/backend/test/*.unit.test.cjs
node --env-file=PRIVATE_DISPOSABLE_ENV --test --test-concurrency=1 apps/backend/test/*.integration.test.cjs
STUDIO_TEST_CHROME=/usr/bin/google-chrome node --experimental-websocket --env-file=PRIVATE_DISPOSABLE_ENV --test --test-concurrency=1 apps/dashboard/test/*.integration.test.cjs
python3 -m unittest discover -s infra/backup
node --env-file=PRIVATE_DISPOSABLE_ENV scripts/qualification/populated-upgrade.mjs
node scripts/qualification/production-stack.mjs  # hosted disposable Docker only
```

The PG integration invocation also supplies the local matching PG17 client/libpq directory and pinned backup Python venv. Run the documented pnpm build before browser tests. Final CI must pass all five jobs on the exact final head: verify (backend/Python/browser/OpenAPI), mobile (analyze/widgets/web/debug+release Android), iOS (simulator debug and no-codesign release), staging-assets (including production Compose rehearsal), and C4 Gates1–3. A failure or skipped required check is not counted as green. The final attestation records actual totals and run IDs without adding duplicate focused reruns or calling12 journeys12 tests.

## Remaining launch blockers and exact owner actions

| Classification | Dependency / owner action required before deployment |
|---|---|
| Technical/business-owner | O-09 remains an unapproved business gate in supplied rules: approve the actual attendance deadline/outcome/chargeability/exception policy, or leave production capture disabled. S18 supplies an explicit opt-in, not approval. O-10 commissions remain unavailable: approve their exclusion from the first release or supply rules and complete that separate workflow. No report claims all12 business features are implemented. |
| Business-owner | Confirm studio policies, package terms/validity, manual payment/evidence/refund authority, final domain/brand, onboarding registration decision, notification categories and responsible release/support operators. Accept real role workflows and finance reconciliation using authorized test accounts. |
| Infrastructure | Authorize a named operator to provision/patch the dedicated KVM1 host, approve DNS/firewall/SSH access, install pinned release, migrate/bootstrap privately, issue/renew real certificates, measure memory/disk/latency, and execute the runbook's restart and compatible rollback rehearsal. No VPS evidence yet. |
| Infrastructure | Commission daily backup timer, off-host encrypted transfer and separate key escrow, retention and alerts, and an isolated restore with parity/ACL/proof rejection/live-app evidence plus measured RPO/RTO. Only then record the operator-reported restore date; setting it is not the rehearsal. |
| External-provider | Supply real SMTP credentials/sender and SPF/DKIM/DMARC; verify TLS, successful inbox receipt, failure/bounce handling and recovery/onboarding delivery with the chosen provider. Local TCP/TLS fixtures do not establish provider reputation or mail delivery. |
| Business-owner/external-provider | Supply Apple/Play developer accounts, final app IDs and metadata/privacy/support/export-compliance answers; Android upload keystore and iOS team/certificate/provisioning. Follow the [mobile release checklist](../milestone-5/S18-MOBILE-RELEASE-CHECKLIST.md), require signing and verify the final artifact identity. |
| Owner-device acceptance | Separately authorize physical Android/iPhone QA for EN/AR/RTL, background/offline recovery, fresh-install/reinstall/Keychain and actual TLS. CI releases are unsigned/no-codesign build checks; no TestFlight/store upload or owner installation occurred. |

The [KVM1 runbook](../deployment/production/KVM1-RUNBOOK.md) specifies installation, secrets, migration/bootstrap, certificate renewal, restart, backup/recovery and rollback procedures. Keep PR20 Draft/unmerged until a separately authorized decision. The remaining dependencies require real owner/provider/host evidence; they are not hidden behind a green pipeline.
