#!/usr/bin/env bash
# Strength Studio — Hostinger KVM1 Production Health & Resource Check
# Safe, read-only operational check for KVM1 (1 vCPU, 4 GB RAM, 50 GB NVMe).
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-compose.production.yml}"
ENV_FILE="${ENV_FILE:-/etc/strength-studio/production.env}"

read_env_var() {
  local key="$1"
  if [ -r "$ENV_FILE" ]; then
    grep -E "^${key}=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | tr -d '\r' || true
  fi
}

BACKUP_DIR="${STUDIO_BACKUP_DIR:-$(read_env_var STUDIO_BACKUP_DIR)}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/strength-studio}"
TLS_CERT_DIR="${PROD_TLS_CERT_DIR:-$(read_env_var PROD_TLS_CERT_DIR)}"
TLS_CERT_DIR="${TLS_CERT_DIR:-/etc/letsencrypt/live/studio}"
MAX_DISK_PCT="${MAX_DISK_PCT:-$(read_env_var MAX_DISK_PCT)}"
MAX_DISK_PCT="${MAX_DISK_PCT:-80}"
MAX_MEM_PCT="${MAX_MEM_PCT:-$(read_env_var MAX_MEM_PCT)}"
MAX_MEM_PCT="${MAX_MEM_PCT:-85}"
MIN_CERT_DAYS="${MIN_CERT_DAYS:-$(read_env_var MIN_CERT_DAYS)}"
MIN_CERT_DAYS="${MIN_CERT_DAYS:-14}"
MAX_BACKUP_AGE_MINUTES="${MAX_BACKUP_AGE_MINUTES:-$(read_env_var MAX_BACKUP_AGE_MINUTES)}"
MAX_BACKUP_AGE_MINUTES="${MAX_BACKUP_AGE_MINUTES:-2160}"

for threshold in "$MAX_DISK_PCT" "$MAX_MEM_PCT" "$MIN_CERT_DAYS" "$MAX_BACKUP_AGE_MINUTES"; do
  [[ "$threshold" =~ ^[0-9]+$ ]] || { echo "Invalid numeric diagnostic threshold"; exit 1; }
done

FAILURES=0

check_pass() { printf '[PASS] %s\n' "$1"; }
check_warn() { printf '[WARN] %s\n' "$1"; }
check_fail() { printf '[FAIL] %s\n' "$1"; FAILURES=$((FAILURES + 1)); }

echo "=== Strength Studio KVM1 Production Healthcheck ($(date -u +%Y-%m-%dT%H:%M:%SZ)) ==="

# 1. Container health status
for svc in postgres backend dashboard nginx; do
  cid="$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps -q "$svc" 2>/dev/null || true)"
  if [ -z "$cid" ]; then
    check_fail "Container '$svc' is not running"
    continue
  fi
  status="$(docker inspect --format '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || echo 'unknown')"
  if [ "$status" = "running/healthy" ]; then
    check_pass "Container '$svc' is $status"
  else
    check_fail "Container '$svc' state is $status"
  fi
done

# 2. Internal backend /api/v1/health/ready check
if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T backend \
  node -e "fetch('http://127.0.0.1:3000/api/v1/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" >/dev/null 2>&1; then
  check_pass "Backend /api/v1/health/ready returned HTTP 200"
else
  check_fail "Backend /api/v1/health/ready failed"
fi

# 3. Disk utilization check (50 GB NVMe guard)
disk_pct="$(df -P / | awk 'NR==2 { gsub(/%/, "", $5); print $5 }')"
if [ "${disk_pct:-100}" -lt "$MAX_DISK_PCT" ]; then
  check_pass "Root NVMe disk usage: ${disk_pct}% (threshold < ${MAX_DISK_PCT}%)"
else
  check_fail "Root NVMe disk usage HIGH: ${disk_pct}% (threshold < ${MAX_DISK_PCT}%)"
fi

# 4. RAM utilization check (4 GB RAM guard)
mem_pct="$(free -m | awk '/^Mem:/ { printf "%d", ($3 * 100) / $2 }')"
if [ "${mem_pct:-100}" -lt "$MAX_MEM_PCT" ]; then
  check_pass "Host RAM usage: ${mem_pct}% (threshold < ${MAX_MEM_PCT}%)"
else
  check_warn "Host RAM usage elevated: ${mem_pct}% (threshold < ${MAX_MEM_PCT}%)"
fi

# 5. Swap presence check (recommended 2 GB swapfile on KVM1)
swap_total="$(free -m | awk '/^Swap:/ { print $2 }')"
if [ "${swap_total:-0}" -ge 1024 ]; then
  check_pass "Swap configured: ${swap_total} MiB"
else
  check_warn "Swap is ${swap_total:-0} MiB (2048 MiB swapfile recommended on 4 GB KVM1)"
fi

# 6. TLS certificate expiry check (if cert exists)
CERT_PATH="${TLS_CERT_DIR}/fullchain.pem"
if [ -f "$CERT_PATH" ]; then
  if openssl x509 -checkend $((MIN_CERT_DAYS * 86400)) -noout -in "$CERT_PATH" >/dev/null 2>&1; then
    check_pass "TLS certificate valid for > ${MIN_CERT_DAYS} days"
  else
    check_fail "TLS certificate expires within ${MIN_CERT_DAYS} days"
  fi
else
  check_fail "TLS certificate not found at $CERT_PATH (check PROD_TLS_CERT_DIR)"
fi

# 7. Configurable backup-recency diagnostic; restore verification and RPO/RTO are separate
if [ -d "$BACKUP_DIR" ]; then
  latest="$(find "$BACKUP_DIR" -maxdepth 1 -name 'studio-*.bak.gcm.json' -mmin "-${MAX_BACKUP_AGE_MINUTES}" | head -n 1 || true)"
  if [ -n "$latest" ] && [ -s "${latest%.json}" ]; then
    check_pass "Recent archive and manifest found within configured age; restore verification is separate"
  else
    check_fail "No encrypted backup manifest found within configured age in $BACKUP_DIR"
  fi
else
  check_fail "Backup directory $BACKUP_DIR does not exist yet"
fi

echo "=== Summary: ${FAILURES} failure(s) ==="
exit "$FAILURES"
