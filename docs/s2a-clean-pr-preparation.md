# S2-A clean PR preparation

28 November 2026. Prepared under the owner mission authorizing a clean Draft PR and a separately delivered next implementation slice. This supersedes earlier Git-action restrictions only; formal product acceptance remains pending.

## Verified baseline and commit classification

- Base: remote `main` at `1fb9c220a4f234f3eb21d87019376b95b7635c7a`, verified using fetch and live remote refs.
- Preserved source: `codex/s2a-client-onboarding-20261127` at `7dfa9264e7420dbd618b50e2c46632169857ce5d`; no changes to its commits, checkout or files.
- Clean branch: `codex/pr-s2a-clean-20261128`, created directly from that main commit.
- `4630462`: S1-B1 implementation, already present by identical tree in squash merge `1fb9c22`; exclude its ancestry and implementation from this PR.
- `153690b`: S1-B1 post-merge documentation only; exclude its report and unrelated inventory rewrites. Existing S1-B1 APIs/UI/migration are legitimate dependencies supplied by main.
- `8b4ebc2`: required S2-A implementation, contracts, migration, R01-R03 corrections and tests; select its changes relative to its parent, not its ancestry.
- `7dfa926`: required audit preflight correction, tests, owner decision history, isolated harness and completed acceptance evidence; include these follow-ups.

The selected patch is the source difference from `153690b` to `7dfa926`, excluding the two shared inventory documents which receive only the scoped S2-A status sections. All non-documentation runtime/test/schema bytes match the preserved source. The earlier post-merge report is replaced by a link to merged PR #5 where a new S2-A report references it. No commercial, booking, scheduling, attendance, ledger or mobile feature is added.

## File inclusion/exclusion map

| File compared with main | Classification | Treatment |
|---|---|---|
| `.env.example` | Required S2-A configuration/test dependency | Include safe configuration names / test discovery only |
| `README.md` | Required S2-A usage/verification documentation | Include |
| `apps/backend/prisma/migrations/20261127000200_client_onboarding/migration.sql` | Required S2-A schema/migration | Include exact source bytes |
| `apps/backend/prisma/schema.prisma` | Required S2-A schema/migration | Include exact source bytes |
| `apps/backend/src/app.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/backend/src/identity/identity.controller.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/backend/src/onboarding/delivery.service.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/backend/src/onboarding/onboarding.controller.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/backend/src/onboarding/onboarding.dto.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/backend/src/onboarding/onboarding.service.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/backend/src/onboarding/security.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/backend/src/platform/audit.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/backend/src/platform/config.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/backend/test/foundation.integration.test.cjs` | Required S2-A tests / existing compatibility assertions | Include exact source bytes |
| `apps/backend/test/onboarding.integration.test.cjs` | Required S2-A tests / existing compatibility assertions | Include exact source bytes |
| `apps/backend/test/onboarding.unit.test.cjs` | Required S2-A tests / existing compatibility assertions | Include exact source bytes |
| `apps/dashboard/app/api/onboarding/[action]/route.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/app/api/studio/v1/[...path]/route.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/app/clients/[id]/page.tsx` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/app/clients/new/page.tsx` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/app/clients/onboarding-admin.tsx` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/app/clients/page.tsx` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/app/globals.css` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/app/onboarding-flow.tsx` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/app/setup-password/page.tsx` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/app/setup/page.tsx` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/app/verify-email/page.tsx` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/lib/onboarding-relay.ts` | Required S2-A implementation or integration | Include exact source bytes |
| `apps/dashboard/test/catalog.integration.test.cjs` | Required S2-A tests / existing compatibility assertions | Include exact source bytes |
| `apps/dashboard/test/chrome.cjs` | Required S2-A tests / existing compatibility assertions | Include exact source bytes |
| `apps/dashboard/test/onboarding.integration.test.cjs` | Required S2-A tests / existing compatibility assertions | Include exact source bytes |
| `docs/api-contract.md` | Required S2-A contracts, decisions or acceptance evidence | Include; correct missing S1-B1 report link only |
| `docs/implementation-roadmap.md` | S2-A status documentation mixed with inherited inventory edits | Include only dated S2-A status sections; retain main baseline |
| `docs/milestone-2-decision-register.md` | Required S2-A contracts, decisions or acceptance evidence | Include; correct missing S1-B1 report link only |
| `docs/milestone-3-next-slices.md` | S2-A status documentation mixed with inherited inventory edits | Include only dated S2-A status sections; retain main baseline |
| `docs/o02-b-onboarding-decision-closure.md` | Required S2-A contracts, decisions or acceptance evidence | Include; correct missing S1-B1 report link only |
| `docs/o02-onboarding-decision-review.md` | Required S2-A contracts, decisions or acceptance evidence | Include; correct missing S1-B1 report link only |
| `docs/open-decisions.md` | Required S2-A contracts, decisions or acceptance evidence | Include; correct missing S1-B1 report link only |
| `docs/permission-matrix.md` | Required S2-A contracts, decisions or acceptance evidence | Include; correct missing S1-B1 report link only |
| `docs/s1b1-post-merge-verification.md` | Excluded inherited S1-B1 post-merge report | Exclude; link to merged PR #5 where needed |
| `docs/s2a-acceptance-review.md` | Required S2-A contracts, decisions or acceptance evidence | Include; correct missing S1-B1 report link only |
| `docs/s2a-human-acceptance-session.md` | Required S2-A contracts, decisions or acceptance evidence | Include; correct missing S1-B1 report link only |
| `docs/s2a-onboarding-implementation.md` | Required S2-A contracts, decisions or acceptance evidence | Include; correct missing S1-B1 report link only |
| `package.json` | Required S2-A configuration/test dependency | Include safe configuration names / test discovery only |
| `packages/api-contract/openapi.json` | Required S2-A implementation or integration | Include exact source bytes |
| `scripts/s2a-acceptance.cjs` | Required isolated acceptance harness | Include; no private artifacts |

No unresolved file-ownership/inclusion question was found. Raw inboxes, proofs, account files, environment secrets, screenshots, private evidence logs, generated builds and dependency directories remain outside Git. The `.env.example` change contains configuration documentation only, not key material.

## Acceptance evidence and qualifications

The [human evidence](s2a-human-acceptance-session.md) records H01-H10 PASS and S01-S11 PASS with S11 qualified: exact Admin logout/Staff login chronology was not technically correlated, although UI behavior was observed. HA-UI-01 remains a Low cosmetic duplicate neutral acknowledgement with one email proof/intent and no duplicate email. Fake transport only; no real sender/provider tested. Optional X01-X05 were not completed. Formal product acceptance is pending and production readiness has not been assessed or approved. These historical human results are retained, not rerun or newly approved by PR preparation.

## Verification on this clean branch

Results are recorded after execution before creating the Draft PR. The target is the existing private loopback test cluster; suites create and drop only their own randomly named databases. No production migration or environment change is permitted.

Executed on the clean branch, before its delivery commit:

| Check | Result |
|---|---|
| Frozen offline dependency install, Prisma generation | PASS; pinned lockfile, no dependency changes |
| Backend and Dashboard production builds | PASS |
| Backend units + Foundation + S2-A integrations | 134 passed, zero failed/skipped |
| Dashboard S2-A relay/Chrome | 11 passed, zero failed/skipped |
| Existing S1-B1 relay/Chrome | 7 passed, zero failed/skipped |
| Existing Client browser history | 8 passed, zero failed/skipped |
| Both TypeScript programs, no emit | Zero diagnostics |
| Prisma schema validation | PASS |
| OpenAPI regeneration comparison | Byte-identical |
| Relative documentation links, source-byte comparison, diff review | PASS |

Commands used pinned Node/pnpm and the private disposable test environment: `pnpm install --frozen-lockfile --offline`, Prisma generate/validate, `pnpm build`, backend `node --test --test-concurrency=1 test/*.unit.test.cjs test/*.integration.test.cjs`, Dashboard onboarding tests, then separate `S1-B1` and `Client browser history` filters with Chrome. Nonselected Dashboard groups were not rerun. Logs/manifests remain external; production was not inspected or changed. No existing migration was edited.

The clean PR is based directly on the verified main commit, so the old branch's squash-merged S1-B1 ancestry is absent. Its historical discussion remains in earlier reports for provenance. The owner separately authorized this clean Draft PR; earlier no-PR statements describe their original tasks. No merge or deployment is authorized.
