# Strength Studio — Hostinger KVM1 Production Deployment Handover

**Date:** 2026-12-30  
**Target Host:** Hostinger KVM1 VPS (1 vCPU, 4 GB RAM, 50 GB storage, Ubuntu 24.04.5 LTS)  
**Topology:** Private Docker network `172.29.0.0/24` (`prod_internal`, `internal: true`), Nginx publishing ports `80`/`443` only, PostgreSQL 17, NestJS Backend, Next.js Dashboard (no Redis required).  
**Deployment Status:** `BLOCKED BY INFRASTRUCTURE` (Assets & rehearsal `COMPLETED AND VERIFIED`; live VPS deployment has **NOT** been executed).

## 1. Prebuilt Immutable Release Artifacts
- Build/export portable verified images on CI or build host (never compile on KVM1):
  - `scripts/release/package_server_images.py --output <dir>`
  - `scripts/release/package_server_images.py --verify <dir>/server-images.manifest.json`
- Reference runbooks in `docs/deployment/`:
  - `KVM1-DEPLOYMENT-RUNBOOK.md`
  - `KVM1-ARCHITECTURE.md`
  - `KVM1-RESOURCE-ASSESSMENT.md`
  - `KVM1-SECURITY-CHECKLIST.md`
  - `KVM1-OWNER-INPUTS.md`
  - `KVM1-BACKUP-RESTORE.md`

## 2. Ordered Live Deployment Procedure (Once Owner Provides Access & Secrets)
1. **Preflight & Hardening:** Verify Ubuntu 24.04.5 LTS, Docker Engine + Compose v2, UFW (`22`, `80`, `443` only), SSH key-only login; run `python3 scripts/ops/kvm1-preflight.py --require-authorized`.
2. **DNS & TLS:** Point `api.<domain>` and `dashboard.<domain>` A-records to KVM1 IP; issue Let's Encrypt certificates and render `infra/nginx/production.conf.template`.
3. **Secrets:** Populate `/etc/strength-studio/.env.production` (`0600`) from `.env.production.example` (distinct 64-hex `AUTH_SIGNING_KEY` and `ONBOARDING_DELIVERY_KEY`, strong `POSTGRES_PASSWORD`/`STUDIO_API_PASSWORD`, `DASHBOARD_ORIGIN`, `TRUSTED_PROXIES=172.29.0.10/32,172.29.0.20/32`, live `SMTP_*`, `BACKUP_ENCRYPTION_KEY`).
4. **Load Images & Migrate:** `docker load` verified portable archive → start `postgres` → run `migrator` (`prisma migrate deploy`, 44 migrations).
5. **First Admin Bootstrap:** Run `production-bootstrap` once with `APP_ENV=production PRODUCTION_BOOTSTRAP_CONFIRMED=true` and `0600` password file.
6. **Start Stack & Verify:** Enable `infra/systemd/strength-studio-production.service` → verify `GET https://api.<domain>/api/v1/health` (`200 OK`), Dashboard login over HTTPS, and one live STARTTLS verification email.
7. **Backup & Restore Drill:** Enable `infra/systemd/strength-studio-backup.timer`, run `studio_backup.py backup` (`PRODUCTION_OPERATIONAL`), and verify `studio_backup.py restore` into a disposable DB.
8. **Rollback:** Stop `backend`/`dashboard`, restore pre-migration encrypted backup, and re-deploy previous pinned image digests.
