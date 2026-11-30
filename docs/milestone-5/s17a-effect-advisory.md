# S17-A Effect dependency advisory resolution

1 December 2026. Scope: resolve the transitive Effect advisory on reviewed candidate
`d091c306f096fd456cee867ab00770ce24e2fa19`, without changing Prisma, application
behavior, migrations, API contracts, mobile dependencies or infrastructure. Existing
milestone PRs #8–#11 remain unchanged. Exact final HEAD and CI links are recorded in
this slice's Draft PR; this document does not authorize merging or deployment.

## Advisory and dependency path

[Upstream GHSA-7589-6fvf-x4pw](https://github.com/Effect-TS/effect/security/advisories/GHSA-7589-6fvf-x4pw)
and the [3.22.1 release](https://github.com/Effect-TS/effect/releases/tag/effect%403.22.1)
confirm CVE-2026-121707, a denial-of-service issue in decoding string template schemas, affecting
versions through 3.22.0 and fixed in 3.22.1. The upstream advisory labels severity
Moderate; the [GitHub-reviewed advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
and fresh pnpm audits report High. The fix addresses the affected version regardless
of that classification difference.

The exact locked dependency paths are:

```text
backend devDependency prisma@6.19.3
  → @prisma/config@6.19.3 → effect@3.21.0

backend production dependency @prisma/client@6.19.3
  → optional Prisma peer resolution prisma@6.19.3
  → @prisma/config@6.19.3 → effect@3.21.0
```

This is also an installed-production-graph finding: an independent production-only
frozen install, with lifecycle scripts disabled, materialized Prisma, its config
package and Effect 3.21.0. It is not dismissed because the direct Prisma dependency
is categorized as development tooling. Package manifests and registry metadata
confirm that `@prisma/config@6.19.3` requests **exactly** Effect 3.21.0.

## Runtime reachability investigation

- Application source has no direct Effect/config imports, template-schema use or
  child-process invocation of Prisma. The API uses the generated Prisma client.
- The installed Prisma config implementation imports Effect and uses structural
  configuration schemas and decoders; it contains no `TemplateLiteral` construction.
- A CommonJS load trace around API startup, database readiness and unauthenticated
  access observed no Effect/config loads in that process.
- All **108 baseline foundation integration tests**, including protected HTTP,
  authorization, transactional and Next.js BFF cases, passed under tracing. API/test
  and BFF processes did not load Effect/config. Prisma generation and migration CLI
  subprocesses did load them, distinguishing runtime handlers from operator tooling.
- A bounded reproduction through the Prisma-resolved Effect package hit its six
  second subprocess timeout on 3.21.0. The new regression exercises valid decoding,
  rejection of a 25,000-colon nonmatching input and rejection of nonstring input.
  It passes on 3.22.1 within the subprocess budget.
- The same trace across all **230 patched backend integration tests** observed
  Effect/config loads only in Prisma CLI subprocesses, with no such loads in the
  application/test/BFF processes.

No externally reachable application exploit was established. This is **not** a
proof of global unreachability: the trace covers CommonJS loading and executed
paths, not every ESM/bundled/custom-plugin path or future configuration. No deployed
production runtime was inspected. The affected library is removed from both the
complete and production-only resolved graphs rather than relying on an exception.

## Smallest compatible remediation

Use the existing parent-qualified override convention in `pnpm-workspace.yaml`:

```yaml
'@prisma/config@6.19.3>effect': 3.22.1
```

This deliberately replaces Prisma config's exact transitive pin. It is a targeted
Effect minor-version update within major 3, with the same direct dependency ranges.
`prisma`, `@prisma/client`, `@prisma/config` and `@prisma/engines` remain 6.19.3.
Installed `fast-check@3.23.2` and
`@standard-schema/spec@1.1.0` remain unchanged, as do the existing multer and
deepmerge-ts overrides. No broad update, Prisma upgrade or audit-fix command is used.

The generated v9 lockfile changes only the override, Effect version/integrity and
its dependency/snapshot references. Normalizing precisely those changes reproduces
the original lockfile byte-for-byte. Importers, other packages and settings are
unchanged. The locked integrity matches the npm registry metadata for 3.22.1.

The new `effect-advisory.unit.test.cjs` runs automatically in the existing backend
unit suite. It resolves the actual Prisma config dependency and bounds a future
vulnerable matcher's CPU consumption in a killable subprocess. It checks behavior,
not a hardcoded package version.

## Validation and limits

Toolchain: Node 22.23.5, repository-pinned pnpm 10.34.9, lockfile version 9.0.
Local database tests use the pre-existing private loopback PostgreSQL 17 test
instance, isolated disposable clones, and new private test authentication keys.
No shared or production database is migrated. Test configuration is ignored by Git.

| Local validation | Result |
|---|---|
| Clean complete `pnpm install --frozen-lockfile` | Passed; lockfile unchanged by installation |
| Independent `--prod --frozen-lockfile --ignore-scripts` install | Passed; only Effect 3.22.1 installed |
| Prisma generation | Passed with 6.19.3 |
| Backend build and dashboard production build/typecheck | Passed |
| Backend unit tests | 16 passed, including the new advisory regression |
| Backend integration tests | 230 passed |
| Dashboard HTTP/Chrome tests | 76 passed |
| Backup Python tests | 3 passed |
| OpenAPI generation and snapshot drift check | Passed; no contract change |
| Production and full `pnpm audit --json` | Zero advisories at every reported severity |
| Integrity, installed dependency graph and exact lockfile diff | Passed; only Effect changes; no affected resolution remains |

The default pnpm lifecycle-script approval policy is unchanged; Prisma generation
was run explicitly. The new security regression first failed on the baseline with
`ETIMEDOUT`, then passed after remediation (about 0.2 seconds including process
startup on this host). This timing is evidence of the bounded test, not a benchmark.

Final exact-head hosted CI results are recorded in the Draft PR.
Local raw evidence is private under
`/home/kraken/strength-studio-m5-s17a-20261201/` and includes baseline/fixed audits,
registry metadata, frozen-install logs, the bounded reproduction, module-load
traces and regression results. No credentials or raw trace files are committed.

Mobile source, Dart lockfile, native configuration and API snapshot are unchanged;
the npm workspace contains only the backend/dashboard. Local mobile rebuilding is
not required for this transitive Node dependency change. The inherited CI still
checks mobile analysis/tests/web and native compilation. Android's existing debug
build uses development signing; no release-signing configuration, key custody or
store action is introduced by this slice. Native compilation does not establish
physical-device acceptance.

Audits are a point-in-time advisory check, not a guarantee against unknown issues.
The override needs review when Prisma is deliberately upgraded later. S17-B,
staging, existing milestone acceptance, device QA and release authorization remain
outside this slice.
