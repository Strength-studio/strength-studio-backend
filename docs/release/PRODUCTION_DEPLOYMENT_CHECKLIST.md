# Strength Studio — Production Deployment Checklist (Hostinger KVM1)

**Date:** 2027-01-01  
**Authoritative Release SHA:** `cf01766ed5bde9729bc625c5476f51348f490e2f`  
**Target Host:** `srv2220893` (`189.72.188.204`, Ubuntu 24.04.5 LTS, Docker `29.10.2`, Compose `v5.8.1`)  
**Policy:** Execute only after explicit owner approval. Never commit `/etc/strength-studio/production.env` or production secrets to Git.

---

## 1. VPS Resource Qualification & Swap Recommendation

Measured KVM1 host capacity (`srv2220893`): **3,915 MiB (3.823 GiB) RAM** (`3.4 GiB` idle available), **0B swap**, **46 GB free NVMe disk**.

| Service (`compose.production.yml`) | Hard Limit (`mem_limit`) | Reservation (`mem_reservation`) |
|---|---:|---:|
| `postgres` | 1,024 MiB | 512 MiB |
| `backend` | 768 MiB | 384 MiB |
| `dashboard` | 768 MiB | 384 MiB |
| `nginx` | 192 MiB | 64 MiB |
| **Steady-State Total (4 services)** | **2,752 MiB** | **1,344 MiB** |
| `migrate` (one-shot, `--profile maintenance`) | 768 MiB | — |

- **Assessment:** Steady-state hard ceilings leave **1,163 MiB (~1.14 GiB)** for Ubuntu OS, Docker daemon, and page cache. One-shot `migrate` (`768 MiB`) + `postgres` (`1,024 MiB`) = `1,792 MiB` when app services are stopped.
- **Swap Recommendation:** A **2 GiB swapfile is NOT strictly mandatory** for steady-state operation if migrations and restores follow the runbook (stopping `backend` and `dashboard` first). However, because `STUDIO_RESTORE_MAX_BYTES` defaults to 1 GiB and transient spikes can occur during Docker image loads or backups, adding a **2 GiB swapfile (`vm.swappiness=10`, <4.5% of the 46 GB free NVMe)** is **recommended as an OOM safety cushion** (not a substitute for capacity testing).

```bash
# [VPS] Optional recommended 2 GiB swapfile (run as root on srv2220893)
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
sysctl -w vm.swappiness=10 && echo 'vm.swappiness=10' > /etc/sysctl.d/99-strength-studio-swap.conf
```

---

## 2. `[LOCAL]` Build, Package & Transfer Immutable Release Archive

Run in `/home/kraken/Programming/Projects/Strength Studio Release` on clean `main` (`cf01766ed5bde9729bc625c5476f51348f490e2f`). Interactive `sudo` is required for Docker (do **not** add `kraken` to the `docker` group):

```bash
# [LOCAL] 1. Verify clean checkout at exact merged SHA
cd "/home/kraken/Programming/Projects/Strength Studio Release"
export SHA="cf01766ed5bde9729bc625c5476f51348f490e2f"
git checkout main && test "$(git rev-parse HEAD)" = "$SHA"

# [LOCAL] 2. Build the 5 immutable images tagged with $SHA
sudo docker build --build-arg STUDIO_SOURCE_SHA="$SHA" -f infra/docker/backend.Dockerfile -t "strength-studio/backend:$SHA" .
sudo docker build --build-arg STUDIO_SOURCE_SHA="$SHA" --target migrator -f infra/docker/backend.Dockerfile -t "strength-studio/migrator:$SHA" .
sudo docker build --build-arg STUDIO_SOURCE_SHA="$SHA" -f infra/docker/dashboard.Dockerfile -t "strength-studio/dashboard:$SHA" .
sudo docker build --build-arg STUDIO_SOURCE_SHA="$SHA" -f infra/docker/postgres.Dockerfile -t "strength-studio/postgres:$SHA" .
sudo docker build --build-arg STUDIO_SOURCE_SHA="$SHA" -f infra/docker/nginx.Dockerfile -t "strength-studio/nginx:$SHA" .

# [LOCAL] 3. Package & verify immutable archive (requires clean git status --porcelain)
sudo python3 scripts/release/package_server_images.py --output "/tmp/ss-release-$SHA"
sudo python3 scripts/release/package_server_images.py --verify "/tmp/ss-release-$SHA/server-images.manifest.json"

# [LOCAL] 4. Transfer archive + manifest to VPS
scp -o IdentityAgent=none -o IdentitiesOnly=yes -i ~/.ssh/id_ed25519 \
  "/tmp/ss-release-$SHA/strength-studio-server-$SHA.tar.gz" \
  "/tmp/ss-release-$SHA/server-images.manifest.json" \
  root@189.72.188.204:/root/
```

---

## 3. `[VPS]` First Installation & Verification (`root@189.72.188.204`)

```bash
# [VPS] 1. Verify archive integrity and load images
export SHA="cf01766ed5bde9729bc625c5476f51348f490e2f"
python3 /opt/strength-studio/scripts/release/package_server_images.py --verify /root/server-images.manifest.json
docker image load --input "/root/strength-studio-server-$SHA.tar.gz"

# [VPS] 2. Prepare private /etc/strength-studio/production.env (chmod 0600) from .env.production.example
install -d -m 0700 /etc/strength-studio /var/backups/strength-studio
cp /opt/strength-studio/.env.production.example /etc/strength-studio/production.env
chmod 0600 /etc/strength-studio/production.env
# Populate real domain, SMTP, freshly generated keys, and STUDIO_RELEASE_ID=$SHA, then validate:
python3 /opt/strength-studio/scripts/ops/kvm1-preflight.py --env-file /etc/strength-studio/production.env

# [VPS] 3. Provision TLS certificate (port 80 free) & define Compose helper
# certbot certonly --standalone -d <PROD_SERVER_NAME>
cd /opt/strength-studio
dc() { docker compose -f compose.production.yml --env-file /etc/strength-studio/production.env "$@"; }

# [VPS] 4. Start PostgreSQL, run mandatory pre-schema encrypted backup & restore rehearsal, then migrate & bootstrap Admin
dc up -d --no-build --wait postgres

# 4a. Mandatory pre-schema encrypted backup & restore rehearsal BEFORE first migration (see docs/deployment/KVM1-BACKUP-RESTORE.md)
#     Use STUDIO_BACKUP_PRE_SCHEMA=true for this one-time empty-DB rehearsal only; never persist it in systemd/cron.
#     Record actual restore time in PRODUCTION_BACKUP_VERIFIED_AT before enabling production workflows.

# 4b. Explicit maintenance-profile migration (startup/restart never auto-migrates)
dc --profile maintenance run --rm --no-deps migrate

# 4c. One-time first Admin bootstrap via root-owned 0600 password file (never pass password in argv)
#     Create /etc/strength-studio/first-admin-password (chmod 0600), run once, then securely remove it:
dc --profile maintenance run --rm --no-deps --user 0:0 \
  -v /etc/strength-studio/first-admin-password:/run/secrets/bootstrap-password:ro \
  -e APP_ENV=production -e PRODUCTION_BOOTSTRAP_CONFIRMED=true \
  -e PRODUCTION_BOOTSTRAP_EXPECTED_DB='strength_studio' \
  -e PRODUCTION_BOOTSTRAP_ADMIN_EMAIL='<owner-mailbox>' \
  -e PRODUCTION_BOOTSTRAP_PASSWORD_FILE=/run/secrets/bootstrap-password \
  migrate node apps/backend/dist/production-bootstrap.js
rm -f /etc/strength-studio/first-admin-password

# [VPS] 5. Start full stack (workflow switches remain false until verified) and run healthcheck
dc up -d --no-build
ENV_FILE=/etc/strength-studio/production.env bash scripts/ops/kvm1-healthcheck.sh
```
