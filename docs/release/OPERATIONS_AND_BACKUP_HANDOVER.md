# Strength Studio — Operations & Backup Handover

**Host:** Hostinger KVM1 (`srv2220893`, `189.72.188.204`, Ubuntu 24.04.5 LTS)  
**Primary Reference Runbooks:** `docs/deployment/KVM1-DEPLOYMENT-RUNBOOK.md`, `docs/deployment/KVM1-BACKUP-RESTORE.md`, `docs/deployment/KVM1-SECURITY-CHECKLIST.md`

## 1. Daily & Weekly Operations

- **Service Health:**
  - `docker compose -f compose.production.yml ps` — confirm `postgres`, `backend`, `dashboard`, `nginx` are `healthy`.
  - Check HTTPS health endpoint and Dashboard login after every restart or upgrade.
- **Resource Monitoring (1 vCPU / 3.8 GiB RAM / 48 GB Disk):**
  - `free -h`, `df -h /`, `docker stats --no-stream` — watch RAM/swap pressure and disk growth (PostgreSQL WAL/data + backups).
- **TLS Certificate Renewal:**
  - Verify Certbot auto-renewal timer (`systemctl list-timers`) and reload Nginx cleanly after certificate renewal.

## 2. Backup & Restore Policy

- **Automated Backups:** Schedule daily `scripts/ops/studio_backup.py` (PostgreSQL logical dump + checksums) via systemd timer or root cron, and sync encrypted backups off-host (do not rely solely on the VPS disk).
- **Retention:** Retain at least 7 daily, 4 weekly, and 3 monthly off-host backups.
- **Restore Drill:** Perform a non-destructive restore drill into a disposable PostgreSQL container before launch and quarterly thereafter (verified in `KVM1-BACKUP-RESTORE.md`).

## 3. Rollback & Incident Response

- **Application Rollback:** Keep the previous immutable release image tarball on the VPS; stop services, restore the pre-upgrade database backup if a destructive schema change occurred, load the previous image tag, and run `docker compose -f compose.production.yml up -d`.
- **Credential Rotation:** Rotate `AUTH_SIGNING_KEY`, `ONBOARDING_DELIVERY_KEY`, `DASHBOARD_CSRF_KEY`, `POSTGRES_PASSWORD`, and SMTP credentials immediately if compromise is suspected; restart `backend` and `dashboard` after updating `.env.production`.
- **Security Patching:** Re-run Trivy (`0.77.0`+) and rebuild base images monthly to pick up upstream Debian 12 security fixes for the 132 currently unfixed OS findings.
