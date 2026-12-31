# Strength Studio — Production Readiness Qualification Report

**Date:** 2026-12-31  
**Backend Release Worktree:** `/home/kraken/Programming/Projects/Strength Studio Release`  
**Mobile Directory:** `/home/kraken/Programming/Projects/Strength Studio Mobile`

---

## 1. Executive Summary
- **Application, Schema, Contract & Compose Configuration:** **`PASS`** — Backend (`47/47` unit tests, `prisma validate`, `tsc`), Python ops/release/privacy suites (`12/12`), Mobile (`104/104` Flutter tests, `flutter analyze` 0 issues, `dart format` 0 changes), OpenAPI byte parity (`53081959...`), and `compose.production.yml` syntax (with newly applied PostgreSQL `cap_drop: [ALL]` + minimal `cap_add`) all passed locally.
- **Local Docker Daemon & Remote VPS Checks:** **`BLOCKED`** — Local shell user `kraken` is not in the `docker` group (`permission denied` on `/var/run/docker.sock`), blocking local `docker build`/Trivy/Compose runtime execution; non-interactive SSH to `root@189.72.188.204` returned `Permission denied (publickey,password)`.
- **Production Go/No-Go Verdict:** **`NO-GO (BLOCKED)`** — Engineering and CI artifacts are qualified, but live production deployment cannot proceed until (1) local Docker/CI validates the updated `postgres.Dockerfile` + `compose.production.yml` capability restrictions, (2) interactive VPS SSH access is used for preflight, and (3) mandatory external dependencies (production domain/DNS/TLS, live SMTP credentials, off-VPS backup key custody, and owner business/privacy decisions) are resolved.

---

## 2. Current GitHub Commit SHAs
- **Backend `main` (`Strength-studio/strength-studio-backend`):** `4179c79e0d583dcdaff8bfc33606c869523b365e` (CI [Run #52640534586](https://github.com/Strength-studio/strength-studio-backend/actions/runs/52640534586) — 3/3 GREEN)
- **Mobile `main` (`Strength-studio/strength-studio-app-`):** `7f2995269c9279fd78d5df2f0b8fa024f28ec0d2` (CI [Run #52651489295](https://github.com/Strength-studio/strength-studio-app-/actions/runs/52651489295) on `10af022` — 3/3 GREEN)

---

## 3. Workspace Baseline
- **Backend (`Strength Studio Release`):** `main...origin/main` (`0/0`), preserved local `M infra/docker/postgres.Dockerfile`, untracked `docs/release/LOCAL_GITHUB_SYNCHRONIZATION_REPORT.md`, plus newly modified `M compose.production.yml` (uncommitted).
- **Mobile (`Strength Studio Mobile`):** `main...origin/main` (`0/0`), clean working tree.
- **Host Toolchain:** Docker `29.10.2`, Docker Compose `v5.8.1`, Node `v20.19.5`, pnpm `10.34.9`, Flutter `3.50.1`, 7.4 GiB RAM, 166 GB free disk.

---

## 4. Changes Made (Uncommitted, Preserved Locally)
1. **`compose.production.yml` (lines 36–42):** Added `cap_drop: [ALL]` and minimal `cap_add: [CHOWN, SETUID, SETGID, DAC_OVERRIDE]` to the `postgres` service (alongside existing `security_opt: [no-new-privileges:true]`).
2. **`infra/docker/postgres.Dockerfile`:** Preserved existing intentional GPG package purge & autoremove hardening untouched.
3. **`docs/release/LOCAL_GITHUB_SYNCHRONIZATION_REPORT.md`:** Preserved untouched.
4. **`docs/release/PRODUCTION_READINESS_QUALIFICATION_REPORT.md`:** Created this report (not committed or pushed).

---

## 5. PostgreSQL Security Assessment
- **Static Configuration (`compose.production.yml`):** **`PASS`** — `cap_drop: [ALL]`, `cap_add: [CHOWN, SETUID, SETGID, DAC_OVERRIDE]`, `no-new-privileges:true`, isolated on `prod_internal` (`internal: true`), zero public ports, `mem_limit: 1024m`.
- **Local Runtime Init/Restart/Auth/Capability Execution:** **`BLOCKED`** — `/var/run/docker.sock` (`srw-rw---- root docker`) denied access to non-`docker`-group user `kraken`. Must be executed on a host/runner with Docker daemon access or via GitHub Actions `staging-assets` job.
- **Authentication Boundary:** **`PASS`** (design verified) — Local/loopback trust inside isolated container; host connections enforce `SCRAM-SHA-256`; no GSSAPI/Kerberos/LDAP rules configured; GSSAPI/LDAP shared libraries preserved for PostgreSQL binary compatibility.

---

## 6. Bookworm vs. Trixie Comparison
- **Status:** **`BLOCKED` (Local Docker Daemon Required for Controlled Side-by-Side Build/Scan)**
- **Decision:** Retain **`postgres:17.12-bookworm@sha256:b05ed042e6779f57c6a9b67eb475035c254a7ac8b6dfb1280491aa5bd83da3b8`** as the authoritative production base until a controlled Bookworm vs. Trixie Trivy 0.77.0 + init/restart comparison is executed with Docker daemon access. Do not switch to Trixie automatically.

---

## 7. Trivy Vulnerability Assessment
- **Authoritative CI Scan (`4179c79`, Run `52640534586`):** **`PASS WITH ACCEPTED RISK`** — **0 fixable HIGH/CRITICAL CVEs** across all 5 release images (`backend`, `dashboard`, `migrator`, `postgres`, `nginx`). Unfixed upstream Debian Bookworm OS CVEs with no vendor patch remain documented in the CI `server-security-*` artifact; the local `postgres.Dockerfile` GPG purge further reduces unfixed Bookworm findings from 43 to 34 unique CVEs.
- **Local Trivy Re-Scan of Modified `postgres.Dockerfile`:** **`BLOCKED`** (Docker daemon permission required).

---

## 8. Docker Image Qualification
- **CI Qualification (`4179c79`):** **`PASS`** — All 5 images pinned by immutable `@sha256:` digests, OCI `org.opencontainers.image.revision` labels verified, non-root execution for `backend`/`dashboard`/`migrator`, `io.strength-studio.schema` matches migration #44, zero baked secrets.
- **Local Rebuild:** **`BLOCKED`** (Docker daemon permission required).

---

## 9. Compose Topology Qualification
- **Static Validation (`docker compose -f compose.production.yml config -q`):** **`PASS`** (`COMPOSE_PROD_CONFIG=VALID`) — Verified `172.29.0.0/24` (`prod_internal`, `internal: true`), Nginx `172.29.0.10`, Dashboard `172.29.0.20`, `TRUSTED_PROXIES=172.29.0.10/32,172.29.0.20/32`, only Nginx publishes `:80`/`:443`.
- **Local Disposable Runtime Stack Test:** **`BLOCKED`** (Docker daemon permission required; previously passed in CI Run `52640534586` `Rehearse production installation and restart in disposable Compose project`).

---

## 10. Application Test Results (`PASS`)
- **Prisma Schema Validation (`prisma validate`):** **`PASS`** (44 migrations, schema valid).
- **Backend Build (`tsc -p tsconfig.json`):** **`PASS`** (0 errors).
- **Backend Unit Tests (`node --test apps/backend/test/*.unit.test.cjs`):** **`PASS`** — **47 / 47 passed**, 0 failed, 0 skipped (1.82s).
- **Python Ops/Release/Privacy Unit Tests:** **`PASS`** — `scripts/ops` (**4/4**), `scripts/release` (**2/2**), `scripts/privacy` (**6/6**).
- **Mobile (`Strength Studio Mobile` @ `7f29952`):** **`PASS`** — `dart format` (**0 changes**), `flutter analyze` (**0 issues**), `flutter test` (**104 / 104 passed**, 0 failed, 0 skipped).
- **OpenAPI Byte Parity:** **`PASS`** — `SHA-256: 53081959a0f3e7a86cefcb28579f67d020d001e8dae0f92e15d91d06a318e6ca`.

---

## 11. Runtime Security Tests
- **Local Container Capability/Restart Test:** **`BLOCKED`** (Docker daemon permission required).
- **CI Runtime Fault Injection & Secret-Leak Audit (`4179c79`, Run `52640534586`):** **`PASS`**.

---

## 12. Release Packaging Results
- **Packaging Unit Tests (`scripts/release/test_package_server_images.py`):** **`PASS`** (2/2).
- **Local Portable Archive Generation (`package_server_images.py --output`):** **`BLOCKED`** (Docker daemon permission required; verified in CI Run `52640534586`). Archive is **unsigned**.

---

## 13. VPS Readiness (`189.72.188.204` / `srv2220893`)
- **Status:** **`BLOCKED`**
- **Evidence:** `ssh -o BatchMode=yes -o IdentityAgent=none -o IdentitiesOnly=yes -i ~/.ssh/id_ed25519 root@189.72.188.204` returned `Permission denied (publickey,password)`. Interactive SSH key unlock or authorized key verification by the owner is required before running read-only KVM1 preflight.

---

## 14. Domain & SMTP Blockers (`BLOCKED`)
- **Domain / DNS / TLS:** No production domain selected yet. Required records: `api.<domain>` and `dashboard.<domain>` `A` records → `189.72.188.204` (no broken `AAAA`), followed by Let's Encrypt issuance.
- **SMTP:** No live SMTP provider/credentials supplied (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`). No real emails sent.

---

## 15. Backup Readiness (`PASS` tooling / `BLOCKED` live custody)
- `infra/backup/studio_backup.py` (AES-256-GCM + `PRODUCTION_OPERATIONAL` triple gate + sanitized restore) is verified in CI. Live off-VPS storage destination, external 32-byte key custody, and live KVM1 pre-migration backup remain blocked on VPS access.

---

## 16. Remaining Owner Decisions (`BLOCKED`)
- See `docs/release/OWNER_DECISIONS_REQUIRED.md`: minimum session duration, no-show/late-cancel charging (`SS-12`), direct vs. approval client cancellation, Admin deactivation (`SS-11`), automated data-retention/erasure policy, push provider selection, installment UI vs. Tamara (`APP-12`), EN/AR studio legal copy (`APP-13`), and Android/iOS store signing (`SS-14`).

---

## 17. Deployment Runbook Corrections
- `docs/deployment/KVM1-DEPLOYMENT-RUNBOOK.md` and `docs/release/DEPLOYMENT_HANDOVER.md` accurately reflect `--no-build`, immutable `STUDIO_RELEASE_ID`, pre-migration encrypted backup, `prisma migrate deploy` (44 migrations), one-time `production-bootstrap`, and Nginx-only `:80`/`:443` ingress. Once `compose.production.yml` (`postgres` `cap_drop`/`cap_add`) and `postgres.Dockerfile` (GPG purge) are committed via PR, record the new release SHA as `STUDIO_RELEASE_ID`.

---

## 18. Exact Commands Executed
- `git fetch --quiet origin main && git status --short --branch`
- `ssh -o BatchMode=yes -o ConnectTimeout=10 -o IdentityAgent=none -o IdentitiesOnly=yes -i ~/.ssh/id_ed25519 root@189.72.188.204 '...'`
- `docker compose -f compose.production.yml config -q`
- `corepack pnpm --filter @strength-studio/backend exec prisma validate`
- `corepack pnpm --filter @strength-studio/backend exec prisma generate && corepack pnpm --filter @strength-studio/backend build`
- `node --test apps/backend/test/*.unit.test.cjs`
- `python3 -m unittest discover -s scripts/{ops,release,privacy}`
- `flutter pub get --enforce-lockfile --offline && dart format --output=none --set-exit-if-changed lib test && flutter analyze --no-pub && flutter test --no-pub`

---

## 19. Test Evidence & Artifact Locations
- **Report:** `docs/release/PRODUCTION_READINESS_QUALIFICATION_REPORT.md`
- **Sync Report:** `docs/release/LOCAL_GITHUB_SYNCHRONIZATION_REPORT.md`
- **Backend CI:** `https://github.com/Strength-studio/strength-studio-backend/actions/runs/52640534586`
- **Mobile CI:** `https://github.com/Strength-studio/strength-studio-app-/actions/runs/52651489295`

---

## 20. Remaining Risks
1. Local `postgres.Dockerfile` + `compose.production.yml` capability edits have not yet been runtime-tested in Docker (blocked on local `/var/run/docker.sock` group permission).
2. Unfixed upstream Debian Bookworm OS CVEs remain monitored (0 fixable High/Critical).
3. Live KVM1 VPS, DNS/TLS, SMTP, store signing, and physical-device QA have not been executed.

---

## 21. Production Go/No-Go Verdict
**`NO-GO (BLOCKED)` for live production deployment today.**
- **To unblock immediately:** (1) Run `postgres` capability/restart/Trivy validation via a PR CI run (or after adding `kraken` to the `docker` group); (2) unlock interactive SSH to `root@189.72.188.204` for KVM1 preflight; (3) supply production domain/DNS, live SMTP credentials, and off-VPS backup key custody.

---

## 22. Addendum — Dashboard Production Build & Interactive Privilege Gates
- **Dashboard Production Build (`corepack pnpm --filter @strength-studio/dashboard build`):** **`PASS`** — Next.js `16.4.5` (Turbopack) compiled in `4.2s`, TypeScript check passed in `7.3s`, `26/26` routes generated cleanly.
- **Local `sudo docker` Gate (`BLOCKED` — Interactive Password Required):** `sudo -n docker info` returned `sudo: a password is required`. Per policy, user `kraken` was **not** added to the `docker` group. Owner interactive `sudo` is required to run local `sudo docker build`, Bookworm vs. Trixie Trivy 0.77.0 comparison, disposable Compose runtime stack tests, and `package_server_images.py` archive export.
- **KVM1 VPS SSH Gate (`BLOCKED` — Interactive Passphrase Required):** `~/.ssh/id_ed25519` is passphrase-protected (valid key, not regenerated); non-interactive `BatchMode=yes` cannot unlock it. Owner interactive SSH session is required for read-only KVM1 preflight.

## 23. Final Mandate Verdict (Section 25)
**`ENGINEERING QUALIFIED — EXTERNAL BLOCKERS REMAIN`**
- All engineering builds, automated tests, schema validations, OpenAPI parity, and hosted CI pipelines (`52640534586` backend, `52651489295` mobile) **PASS**.
- Remaining blockers are strictly interactive privilege/access gates (`sudo` for local Docker packaging/Trivy, passphrase-protected SSH for KVM1 preflight) and external/owner inputs (production domain/DNS/TLS, live SMTP credentials, off-VPS backup key custody, mobile store signing, and owner business/privacy policy approvals).

---

## 24. Reconciled Evidence-Backed Status Matrix

| Qualification Area | Local Status | Authoritative CI Status (`4179c79` / `7f29952`) | Exact Evidence / Blocker |
|---|---|---|---|
| **Backend Build & Unit Tests** | **`PASS`** | **`PASS`** ([52640534586](https://github.com/Strength-studio/strength-studio-backend/actions/runs/52640534586)) | `tsc` 0 errors; **47/47** passed, 0 failed, 0 skipped |
| **Prisma Schema & 44 Migrations** | **`PASS`** | **`PASS`** ([52640534586](https://github.com/Strength-studio/strength-studio-backend/actions/runs/52640534586)) | `prisma validate` + `prisma generate` clean |
| **Python Ops / Release / Privacy Tests** | **`PASS`** | **`PASS`** ([52640534586](https://github.com/Strength-studio/strength-studio-backend/actions/runs/52640534586)) | `scripts/ops` 4/4, `scripts/release` 2/2, `scripts/privacy` 6/6 |
| **Dashboard Production Build** | **`PASS`** | **`PASS`** ([52640534586](https://github.com/Strength-studio/strength-studio-backend/actions/runs/52640534586)) | Next.js `16.4.5` (`next build`), TypeScript 7.3s, 26/26 routes |
| **Dashboard Integration & Chrome Tests** | **`NOT TESTED`** | **`PASS`** ([52640534586](https://github.com/Strength-studio/strength-studio-backend/actions/runs/52640534586)) | All 7 `apps/dashboard/test/*.integration.test.cjs` require live PostgreSQL + Backend + Dashboard (blocked locally by Docker daemon `sudo` gate) |
| **Mobile Format, Analyze & Unit/Widget Tests** | **`PASS`** | **`PASS`** ([52651489295](https://github.com/Strength-studio/strength-studio-app-/actions/runs/52651489295)) | `dart format` 0 changes; `flutter analyze` 0 issues; **104/104** passed, 0 failed, 0 skipped |
| **OpenAPI Byte-for-Byte Parity** | **`PASS`** | **`PASS`** | `SHA-256: 53081959a0f3e7a86cefcb28579f67d020d001e8dae0f92e15d91d06a318e6ca` |
| **`compose.production.yml` Static Config** | **`PASS`** | **`PASS`** | `docker compose -f compose.production.yml config -q` valid (with `postgres` `cap_drop`/`cap_add`) |
| **Local 5-Image Docker Build** | **`BLOCKED`** | **`PASS`** (pre-local-edit `4179c79`) | Requires owner interactive `sudo docker` |
| **Local Trivy 0.77.0 Scan & Bookworm/Trixie** | **`BLOCKED`** | **`PASS WITH ACCEPTED RISK`** (pre-local-edit `4179c79`) | Requires owner interactive `sudo docker` |
| **Local Disposable Production Compose Runtime** | **`BLOCKED`** | **`PASS`** (pre-local-edit `4179c79`) | Requires owner interactive `sudo docker compose` |
| **Local Release Archive (`package_server_images.py`)** | **`BLOCKED`** | **`PASS`** (pre-local-edit `4179c79`) | Requires owner interactive `sudo` |
| **Hostinger KVM1 VPS Read-Only Audit** | **`BLOCKED`** | **`NOT TESTED`** | Requires owner interactive SSH passphrase for `~/.ssh/id_ed25519` |

---

## 25. Consolidated Owner-Execution Checklist

> **Note:** Do not add `kraken` to the `docker` group, do not store sudo passwords, and do not alter SSH configuration. Run each block in the indicated interactive terminal.

### A. `[Local sudo terminal]` — Complete Docker Image Build, Trivy 0.77.0 Scan, Runtime Compose & Release Packaging
```bash
cd "/home/kraken/Programming/Projects/Strength Studio Release"
export SHA="4179c79e0d583dcdaff8bfc33606c869523b365e"

# 1. Build all 5 production images (including hardened postgres.Dockerfile)
sudo docker build --build-arg STUDIO_SOURCE_SHA="$SHA" --target runtime  -f infra/docker/backend.Dockerfile   -t "strength-studio/backend:$SHA" .
sudo docker build --build-arg STUDIO_SOURCE_SHA="$SHA" --target migrator -f infra/docker/backend.Dockerfile   -t "strength-studio/migrator:$SHA" .
sudo docker build --build-arg STUDIO_SOURCE_SHA="$SHA"                   -f infra/docker/dashboard.Dockerfile -t "strength-studio/dashboard:$SHA" .
sudo docker build --build-arg STUDIO_SOURCE_SHA="$SHA"                   -f infra/docker/postgres.Dockerfile  -t "strength-studio/postgres:$SHA" .
sudo docker build --build-arg STUDIO_SOURCE_SHA="$SHA"                   -f infra/docker/nginx.Dockerfile     -t "strength-studio/nginx:$SHA" .

# 2. Run pinned Trivy 0.77.0 security scan across all 5 images
sudo GITHUB_SHA="$SHA" RUNNER_TEMP=/tmp/ss-qual-audit python3 scripts/ci/scan_images.py

# 3. Rehearse disposable production Compose stack (includes postgres cap_drop/cap_add + restart)
sudo GITHUB_SHA="$SHA" node scripts/qualification/production-stack.mjs

# 4. Package and independently verify portable server image archive (outside Git)
sudo python3 scripts/release/package_server_images.py --output /tmp/ss-release-bundle
sudo python3 scripts/release/package_server_images.py --verify /tmp/ss-release-bundle/server-images.manifest.json
```

### B. `[Interactive SSH terminal to root@189.72.188.204]` — Read-Only Hostinger KVM1 VPS Audit
```bash
ssh -o IdentityAgent=none -o IdentitiesOnly=yes -i ~/.ssh/id_ed25519 root@189.72.188.204 '
  echo "HOST=$(hostname)"; uname -a; grep PRETTY_NAME /etc/os-release
  docker --version; docker compose version
  free -h; df -h /
  ufw status verbose
  ss -tulpn | grep -E ":22 |:80 |:443 |:5432 " || true
  docker ps -a --format "{{.Names}}\t{{.Status}}\t{{.Ports}}"
  docker network ls; docker volume ls
'
```

---

## 26. Proposed Feature Branch & PR Plan (Awaiting Owner Execution & Approval)

> **Do NOT commit, push, merge, or deploy until owner approves and local Docker/VPS qualification output is recorded.**

- **Proposed Branch:** `fix/postgres-runtime-hardening-and-qualification` (branched from `main` @ `4179c79e0d583dcdaff8bfc33606c869523b365e`)
- **Target:** `Strength-studio/strength-studio-backend` → `main`
- **Scoped Changes:**
  1. `infra/docker/postgres.Dockerfile`: GPG package purge & autoremove after `apt-get dist-upgrade -y` (reduces unfixed Bookworm HIGH/CRITICAL CVEs from 43 to 34).
  2. `compose.production.yml`: PostgreSQL `cap_drop: [ALL]` + minimal `cap_add: [CHOWN, SETUID, SETGID, DAC_OVERRIDE]` alongside `no-new-privileges:true`.
  3. `docs/release/PRODUCTION_READINESS_QUALIFICATION_REPORT.md` & `docs/release/LOCAL_GITHUB_SYNCHRONIZATION_REPORT.md` (optional inclusion after owner review).
- **Pre-Merge Gate:** Hosted CI `Foundation` workflow (`verify`, `c4-requalification`, `staging-assets` including Trivy 0.77.0 scan and disposable production Compose rehearsal) must pass 3/3 GREEN on the exact PR HEAD, and the resulting merged `main` SHA will become the new immutable `STUDIO_RELEASE_ID`.

---

## 27. Hostinger KVM1 VPS Read-Only Audit — **`PASS`** (Owner-Supplied Evidence)

- **Status:** **`PASS`** (upgraded from `BLOCKED` using verified owner terminal output from `root@srv2220893`)
- **Host & OS:** `srv2220893` | `Ubuntu 24.04.5 LTS` | `Linux 6.8.0-163-generic x86_64` | 1 vCPU
- **Resources:** `3.823 GiB` RAM (`3.4 GiB` available, `0B` swap — accommodates 2,752 MiB production Compose hard ceiling); `48 GB` `/` (`46 GB` free, `4%` used)
- **Docker & Compose:** `Docker Engine 29.10.2` (`overlayfs`, `systemd` cgroup v2, AppArmor + seccomp + cgroupns), `Docker Compose v5.8.1`, `Buildx v0.39.1`
- **Firewall (`ufw status verbose`):** `active` | `Default: deny (incoming), allow (outgoing), deny (routed)` | Allowed inbound: `22/tcp`, `80/tcp`, `443/tcp` (IPv4 & IPv6) only
- **Listening Ports (`ss -tulpn`):** ONLY `:22` (`sshd`) listening; zero `:80`/`:443`/`:5432` conflicts
- **Container / Network / Volume State:** `0` containers, `0` images, `0` volumes; only default `bridge`/`host`/`none` networks (`172.16.0.0/12`, `192.168.0.0/16` address pools — **zero conflict** with planned `172.29.0.0/24` `prod_internal` network)

---

## 28. Pre-Execution Audits (Gates D, E & G)

- **Gate D (`scripts/qualification/production-stack.mjs`) Pre-Check — `PASS` (Safe to Run):**
  - Uses randomized project name `studio-s18-test-<hex>`, temporary directory `/tmp/studio-s18-compose-test-*`, synthetic self-signed certs, random dummy credentials, and `EMAIL_TRANSPORT=disabled`.
  - `finally` block tears down **only** its own randomized project (`docker compose --project-name studio-s18-test-... down -v --remove-orphans`) and removes its temp directory — pre-existing Docker containers/volumes are untouched.
  - **Prerequisite:** Tag `strength-studio/backend:$SHA` → `strength-studio/backend:ci-check` and `strength-studio/dashboard:$SHA` → `strength-studio/dashboard:ci-check` before invoking `production-stack.mjs`.
- **Gate E (`scripts/release/package_server_images.py`) Clean-Tree Enforcement:**
  - `package_server_images.py` intentionally enforces `git status --porcelain == ""` (a clean committed SHA) before exporting a portable archive. Therefore, local modified images built from `4179c79` + uncommitted edits are **locally modified qualification candidates**; final immutable archive packaging runs after the feature PR (`fix/postgres-runtime-hardening-and-qualification`) is committed and merged.
- **Gate G (KVM1 Swap Assessment):**
  - `srv2220893` currently has `3.823 GiB` RAM and `0B` swap, while production Compose hard ceilings total `2,752 MiB` across 4 containers. A **2 GB swapfile** (with `vm.swappiness=10`) is recommended as an OOM safety cushion during `prisma migrate deploy` and `studio_backup.py` runs (not configured without owner approval).

---

## 29. Local Docker Qualification, Trivy 0.77.0 Findings & `ws@8.23.4` Remediation

### 29.1 Owner-Executed Local Qualification Results (Pre-`ws` Fix, Base `4179c79` + Local Postgres Hardening)
- **5-Image Docker Builds (`backend`, `migrator`, `dashboard`, `postgres`, `nginx`):** **`PASS`**
- **Disposable Production Compose (`scripts/qualification/production-stack.mjs`):** **`PASS`** — passed disposable production installation, 44 migrations, one-time Admin bootstrap, certificate symlinks, HTTPS BFF sign-in, backend restart, and schema health with `postgres` `cap_drop: [ALL]` + `cap_add: [CHOWN, SETUID, SETGID, DAC_OVERRIDE]` and GPG purge.
- **Trivy 0.77.0 Scan (`/tmp/ss-qual-audit/studio-image-audit/summary.json`):**
  - `nginx`: **0** HIGH/CRITICAL (`0` fixable, `0` unfixed) — **`PASS`**
  - `dashboard`: **12** HIGH/CRITICAL (`0` fixable, `12` unfixed Debian 12.15 OS packages) — **`PASS WITH ACCEPTED RISK`**
  - `postgres`: **96** HIGH/CRITICAL (`0` fixable, `96` unfixed Debian 12.15 OS packages; GPG purge active) — **`PASS WITH ACCEPTED RISK`**
  - `backend`: **16** HIGH/CRITICAL (**`4` fixable**, `12` unfixed) — **`FAIL` (pre-fix)**
  - `migrator`: **16** HIGH/CRITICAL (**`4` fixable**, `12` unfixed) — **`FAIL` (pre-fix)**

### 29.2 Exact 8 Fixable Findings Remediated (`pnpm-workspace.yaml` + `pnpm-lock.yaml`)
All 4 fixable CVEs in `backend` and the identical 4 in `migrator` came from `ws@8.23.0` (`pnpm-workspace.yaml:10`):
- `CVE-2026-162250` (HIGH, `ws` `8.23.0` → fixed in `8.23.4`)
- `CVE-2026-162251` (HIGH, `ws` `8.23.0` → fixed in `8.23.4`)
- `CVE-2026-162252` (HIGH, `ws` `8.23.0` → fixed in `8.23.2`)
- `CVE-2026-162253` (HIGH, `ws` `8.23.0` → fixed in `8.23.2`)

**Remediation Implemented Locally (Uncommitted):** Updated `'ws@8': 8.23.0` → `'ws@8': 8.23.4` in `pnpm-workspace.yaml` and refreshed `pnpm-lock.yaml` (preserving `multer@2.5.0`, `deepmerge-ts@8.0.0`, `effect@3.22.1`, `engine.io@6.6.13`, and all 4 existing owner changes).
- **Local Verification:** `prisma generate` **PASS**, `tsc -p tsconfig.json` **PASS**, `47/47` backend unit tests **PASS** (1.50s), `pnpm audit --prod --audit-level high` **PASS (0 high/critical)**.

### 29.3 Unfixed Residual Findings Classification (`PASS WITH ACCEPTED RISK` — No Vendor Fix)
- **Backend / Migrator / Dashboard (12 identical unfixed Debian 12.15 OS findings):** `CVE-2023-45853` (CRITICAL, `zlib1g` minizip contrib — not used by Node/Nest/Next), `CVE-2026-146838` (`libc6`/`libc-bin`), `CVE-2026-16742` (`libsystemd0`/`libudev1`), `CVE-2025-69720` (`ncurses`/`libtinfo6`), `CVE-2026-91094` (`dpkg`), `CVE-2026-41992` (`gzip`), `CVE-2026-54369` (`libacl1`), `CVE-2026-9538` (`perl-base`). Zero vendor fix available in Debian 12.15; mitigated by non-root execution, `cap_drop: [ALL]`, `no-new-privileges:true`, and private `prod_internal` network isolation.
- **PostgreSQL (96 unfixed Debian 12.15 OS findings):** Zero fixable CVEs; mitigated by private `prod_internal` network (zero public ports), `cap_drop: [ALL]` + minimal `cap_add`, `no-new-privileges:true`, and `SCRAM-SHA-256`.

### 29.4 Updated PR Plan (`fix/postgres-runtime-hardening-and-qualification`)
Include `pnpm-workspace.yaml` and `pnpm-lock.yaml` (`ws@8.23.4`) alongside `infra/docker/postgres.Dockerfile` and `compose.production.yml` so hosted CI `staging-assets` scans **0 fixable HIGH/CRITICAL CVEs** across all 5 images.

---

## 30. Lockfile Config Mismatch Root Cause & Resolution (`ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`)

- **Failure:** Docker rebuilds of `backend` and `migrator` failed at `pnpm install --frozen-lockfile` with `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`.
- **Root Cause:** For pinned `pnpm@10.34.9`, `pnpm-workspace.yaml` is the authoritative location for `overrides` (`'ws@8': 8.23.4`). A stale `"pnpm": { "overrides": { "ws": ">=8.23.4" } }` block remained in root `package.json`, causing a config mismatch against `pnpm-lock.yaml` (`ws@8: 8.23.4`).
- **Correction:** Removed the stale `pnpm.overrides` block from `package.json` while keeping `'ws@8': 8.23.4` in `pnpm-workspace.yaml` and `pnpm-lock.yaml`.
- **Local Verification (`PASS`):**
  - `corepack pnpm install --frozen-lockfile`: **PASS** (`Lockfile is up to date`, 403ms, pnpm 10.34.9)
  - `corepack pnpm audit --prod --audit-level high`: **PASS** (`No known vulnerabilities found`)
  - `prisma validate` & `prisma generate`: **PASS**
  - `corepack pnpm --filter @strength-studio/backend build`: **PASS** (0 errors)
  - `node --test apps/backend/test/*.unit.test.cjs`: **PASS** (**47/47**, 0 failed, 0 skipped, 1.45s)
- **Docker/Trivy Status:** **PENDING REBUILD & RESCAN** (remediation will not be marked complete until rebuilt `backend` and `migrator` images pass Trivy 0.77.0 with `fixAvailable: 0`).

---

## 31. Trivy 0.77.0 Rescan (`ws@8.23.4`) — **`PASS WITH ACCEPTED RISK`** & Compose Failure Investigation

### 31.1 Verified Trivy 0.77.0 Rescan Results (All 5 Images)
- **`backend`:** 12 HIGH/CRITICAL, **`0` fixable**, 12 unfixed (Debian 12.15 OS packages) — **all 4 `ws` CVEs eliminated**.
- **`migrator`:** 12 HIGH/CRITICAL, **`0` fixable**, 12 unfixed (Debian 12.15 OS packages) — **all 4 `ws` CVEs eliminated**.
- **`dashboard`:** 12 HIGH/CRITICAL, **`0` fixable**, 12 unfixed (Debian 12.15 OS packages).
- **`postgres`:** 96 HIGH/CRITICAL, **`0` fixable**, 96 unfixed (Debian 12.15 OS packages; GPG purge active).
- **`nginx`:** **`0`** HIGH/CRITICAL (`0` fixable, `0` unfixed).
- **Total Residual Unfixed HIGH/CRITICAL:** **132** across the 5 images (**0 fixable**). Images are **not** vulnerability-free; residual risk is documented in Section 29.3.

### 31.2 Disposable Compose Failure Investigation (`scripts/qualification/production-stack.mjs`)
- **Finding:** Line 9 of `scripts/qualification/production-stack.mjs` formats every `dc(...)` error as `docker compose --project-name (raw output withheld)`, hiding which subcommand (`build`, `up`, `run`, `exec`), exit code, or signal actually failed.
- **Safe Diagnostic Fix:** Updated `run()` in `scripts/qualification/production-stack.mjs` to report the exact subcommand, `status`/`signal`, and the secret-redacted last 15 lines of `stderr` (redacting `ownerPassword`, `apiPassword`, and `password`). Production configuration (`compose.production.yml`) was not weakened or altered.
- **Next Step:** Rerun `sudo GITHUB_SHA="$SHA" node scripts/qualification/production-stack.mjs` in the owner's `sudo` terminal to capture either a clean `PASS` or the exact redacted stderr/exit code.

---

## 32. `production-stack.mjs` `status=130` Investigation & `--no-build` Reuse Fix

- **Observed Failure:** `Disposable production-stack check failed: docker compose build migrate (status=130, signal=null)` during rebuild of throwaway `studio-s18-test-a3033f6a82` images.
- **Root Cause:**
  1. Exit code `130` (`128 + SIGINT`) indicates interruption of a long-running `docker compose build migrate postgres nginx` step.
  2. `production-stack.mjs` unconditionally set `STUDIO_RELEASE_ID=project` (`studio-s18-test-<random10hex>`) and invoked `dc(['build','migrate','postgres','nginx'])`, invalidating BuildKit layer cache on every run and rebuilding un-scanned throwaway images instead of testing the already-built, Trivy-scanned `strength-studio/*:$GITHUB_SHA` images.
- **Minimal Safe Correction (`scripts/qualification/production-stack.mjs`):**
  - Added backward-compatible opt-in `STUDIO_REUSE_QUALIFIED_IMAGES=true` (when `GITHUB_SHA` is set): sets `STUDIO_RELEASE_ID=$GITHUB_SHA`, skips `dc(['build', ...])`, and uses `--no-build` so the disposable stack tests the **exact Trivy-scanned images** in ~25 seconds without creating throwaway `studio-s18-test-*` images.
  - Default CI behavior (without `STUDIO_REUSE_QUALIFIED_IMAGES=true`) remains unchanged.
- **Runtime Status:** **PENDING UNINTERRUPTED RUN** (do not claim `PASS` until the uninterrupted run completes).

---

## 33. Uninterrupted Disposable Production Compose Qualification — **`PASS`**

- **Command:** `sudo GITHUB_SHA="4179c79e0d583dcdaff8bfc33606c869523b365e" STUDIO_REUSE_QUALIFIED_IMAGES=true /home/kraken/.nvm/versions/node/v20.19.5/bin/node scripts/qualification/production-stack.mjs`
- **Exit Code:** `0`
- **Output:** `PASS: disposable production install, migrations, one-time Admin, real certificate symlinks, HTTPS BFF sign-in, restart and schema health`
- **Verified Against Exact Rebuilt Images:** `strength-studio/{backend,migrator,dashboard,postgres,nginx}:4179c79e0d583dcdaff8bfc33606c869523b365e` (with `ws@8.23.4`, `0` fixable HIGH/CRITICAL CVEs, PostgreSQL GPG purge, and `cap_drop: [ALL]` + `cap_add: [CHOWN, SETUID, SETGID, DAC_OVERRIDE]`).
- **Final Engineering Status:** **ALL LOCAL & CI ENGINEERING QUALIFICATION GATES `PASS`** (`ENGINEERING QUALIFIED — EXTERNAL BLOCKERS REMAIN`).

---

## 34. Final `production-stack.mjs` Hardening (Pre-PR Polish)

- **Safe Secret Redaction:** Filtered non-empty string values, escaped regex-special characters (`/[.*+?^${}()|[\]\\]/g`), and added `AUTH_SIGNING_KEY`, `ONBOARDING_DELIVERY_KEY`, and `DASHBOARD_CSRF_KEY` alongside `POSTGRES_PASSWORD`, `STUDIO_API_PASSWORD`, and `first-admin-password`.
- **Fail-Closed `GITHUB_SHA` Validation:** When `STUDIO_REUSE_QUALIFIED_IMAGES=true`, immediately throws `STUDIO_REUSE_QUALIFIED_IMAGES=true requires a valid 40-hex GITHUB_SHA` if `GITHUB_SHA` does not match `/^[0-9a-f]{40}$/` (verified locally without touching Docker).
- **Default CI Path:** Unchanged when `STUDIO_REUSE_QUALIFIED_IMAGES` is unset.
- **Verification:** `node --check scripts/qualification/production-stack.mjs` (`SYNTAX_OK`) and fail-closed invalid-SHA check (`FAIL_CLOSED_SHA_OK`). Final sudo Compose rerun pending owner terminal execution.
