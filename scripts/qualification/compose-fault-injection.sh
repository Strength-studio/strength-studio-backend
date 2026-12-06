#!/usr/bin/env bash
# S17-C4 Requalification Gate 3: Isolated Docker Compose Runtime Fault Injection (Phase K)
# Strictly loopback-bound (127.0.0.1), strictly synthetic staging credentials, always torn down cleanly.
set -euo pipefail

WORK_DIR="$(mktemp -d)"
CERT_DIR="$WORK_DIR/certs"
ENV_FILE="$WORK_DIR/staging.env"
PROJECT_NAME="strength-studio-c4-fault"
HTTPS_PORT="18443"
HTTP_PORT="18080"

mkdir -p "$CERT_DIR"
chmod 0700 "$WORK_DIR"

PG_PASS="$(openssl rand -hex 16)"
API_PASS="$(openssl rand -hex 16)"
AUTH_KEY="$(openssl rand -hex 32)"
DELIVERY_KEY="$(openssl rand -hex 32)"
CSRF_KEY="$(openssl rand -hex 32)"
ADMIN_EMAIL="admin.fault@staging.local"
ADMIN_PASS="Fault-Injection-Staging-Passphrase-2026!"

cleanup() {
  echo "[C4-COMPOSE] Tearing down isolated staging compose stack..."
  docker compose -p "$PROJECT_NAME" -f compose.staging.yml --env-file "$ENV_FILE" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

openssl req -x509 -nodes -days 1 -newkey rsa:2048 \
  -subj "/CN=127.0.0.1" \
  -keyout "$CERT_DIR/staging.key" \
  -out "$CERT_DIR/staging.crt" 2>/dev/null
chmod 0644 "$CERT_DIR/staging.crt" "$CERT_DIR/staging.key"

cat >"$ENV_FILE" <<EOF
NODE_ENV=staging
APP_ENV=staging
STAGING_POSTGRES_DB=strength_studio_staging
POSTGRES_PASSWORD=$PG_PASS
STUDIO_API_PASSWORD=$API_PASS
DATABASE_URL=postgresql://studio_api:$API_PASS@postgres:5432/strength_studio_staging?schema=public&connection_limit=4
MIGRATION_DATABASE_URL=postgresql://postgres:$PG_PASS@postgres:5432/strength_studio_staging?schema=public
AUTH_SIGNING_KEY=$AUTH_KEY
ONBOARDING_DELIVERY_KEY=$DELIVERY_KEY
DASHBOARD_CSRF_KEY=$CSRF_KEY
DASHBOARD_ORIGIN=https://127.0.0.1:$HTTPS_PORT
API_BASE_URL=http://backend:3000
API_INTERNAL_HTTP_ALLOWLIST=backend
STAGING_NGINX_IP=172.28.0.10
STAGING_DASHBOARD_IP=172.28.0.20
TRUSTED_PROXIES=172.28.0.10/32,172.28.0.20/32
STAGING_BIND_IP=127.0.0.1
STAGING_HTTP_PORT=$HTTP_PORT
STAGING_HTTPS_PORT=$HTTPS_PORT
STAGING_TLS_CERT_DIR=$CERT_DIR
EMAIL_TRANSPORT=sandbox
STAGING_ATTENDANCE_ENABLED=true
STAGING_NOTIFICATIONS_ENABLED=true
STAGING_EMAIL_SANDBOX_MODE=file
STAGING_EMAIL_SANDBOX_DIR=/var/lib/strength-studio/sandbox-mail
STAGING_EMAIL_SANDBOX_ALLOWLIST=.example,.invalid,.test,staging.local
STAGING_EMAIL_SANDBOX_MAX_MESSAGES=500
STAGING_EMAIL_SANDBOX_LOG_EVENTS=true
STAGING_WORKERS_ENABLED=true
STAGING_WORKER_INTERVAL_MS=5000
STAGING_WORKER_BATCH_SIZE=25
STAGING_WORKER_CONCURRENCY=2
STAGING_BOOTSTRAP_ENABLED=false
STAGING_BOOTSTRAP_EXPECTED_DB=strength_studio_staging
STAGING_BOOTSTRAP_ADMIN_EMAIL=$ADMIN_EMAIL
STAGING_BOOTSTRAP_ADMIN_PASSWORD=$ADMIN_PASS
STAGING_BOOTSTRAP_SYNTHETIC_DOMAIN=staging.local
STAGING_BOOTSTRAP_SYNTHETIC_PASSWORD=
EOF
chmod 0600 "$ENV_FILE"

dc() {
  docker compose -p "$PROJECT_NAME" -f compose.staging.yml --env-file "$ENV_FILE" "$@"
}

echo "[C4-COMPOSE] Building staging Backend, Migrator & Dashboard images..."
docker build --target builder -f infra/docker/backend.Dockerfile -t strength-studio/backend-migrator:c4 .
dc build backend dashboard

echo "[C4-COMPOSE] Starting PostgreSQL..."
dc up -d postgres --wait

echo "[C4-COMPOSE] Running Prisma migrations & one-shot synthetic staging bootstrap..."
docker run --rm --network "${PROJECT_NAME}_staging_internal" \
  -e DATABASE_URL="postgresql://studio_api:$API_PASS@postgres:5432/strength_studio_staging?schema=public" \
  -e MIGRATION_DATABASE_URL="postgresql://postgres:$PG_PASS@postgres:5432/strength_studio_staging?schema=public" \
  strength-studio/backend-migrator:c4 \
  node apps/backend/node_modules/prisma/build/index.js migrate deploy --schema apps/backend/prisma/schema.prisma

dc run --rm --no-deps \
  -e MIGRATION_DATABASE_URL="postgresql://postgres:$PG_PASS@postgres:5432/strength_studio_staging?schema=public" \
  -e STAGING_BOOTSTRAP_ENABLED=true \
  -e STAGING_BOOTSTRAP_EXPECTED_DB=strength_studio_staging \
  -e STAGING_BOOTSTRAP_ADMIN_EMAIL="$ADMIN_EMAIL" \
  -e STAGING_BOOTSTRAP_ADMIN_PASSWORD="$ADMIN_PASS" \
  -e STAGING_BOOTSTRAP_SYNTHETIC_DOMAIN=staging.local \
  backend node apps/backend/dist/staging-bootstrap.js

echo "[C4-COMPOSE] Starting Backend, Dashboard, and Nginx..."
dc up -d --wait backend dashboard nginx

wait_ready() {
  for i in $(seq 1 40); do
    code="$(curl -sk -o /dev/null -w '%{http_code}' "https://127.0.0.1:$HTTPS_PORT/api/v1/health/ready" || true)"
    if [ "$code" = "200" ]; then
      return 0
    fi
    sleep 1
  done
  echo "[C4-COMPOSE] ERROR: /api/v1/health/ready did not return 200"
  dc logs --tail=80
  return 1
}

wait_ready
DASH_CODE="$(curl -sk -o /dev/null -w '%{http_code}' "https://127.0.0.1:$HTTPS_PORT/")"
test "$DASH_CODE" = "200"
echo "[C4-COMPOSE] Baseline HTTPS health/ready=200 & dashboard=200 verified."

# Authenticate as synthetic staging Admin
LOGIN_JSON="$(curl -sk -X POST "https://127.0.0.1:$HTTPS_PORT/api/v1/auth/login" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASS\"}")"
TOKEN="$(printf '%s' "$LOGIN_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin)["accessToken"])')"
test -n "$TOKEN"

# FAULT 1: Duplicate concurrent idempotent write -> single effect
echo "[C4-COMPOSE] Fault 1: Concurrent duplicate idempotent command..."
IDEMP_KEY="fault-idem-$(openssl rand -hex 8)"
CODE_SUFFIX="$(openssl rand -hex 3 | tr '[:lower:]' '[:upper:]')"
PAYLOAD="{\"code\":\"FLT-$CODE_SUFFIX\",\"name\":\"Fault Idem $CODE_SUFFIX\",\"mode\":\"GROUP\"}"
curl -sk -X POST "https://127.0.0.1:$HTTPS_PORT/api/v1/session-types" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -H "Idempotency-Key: $IDEMP_KEY" \
  -d "$PAYLOAD" >"$WORK_DIR/idem1.json" &
PID1=$!
curl -sk -X POST "https://127.0.0.1:$HTTPS_PORT/api/v1/session-types" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -H "Idempotency-Key: $IDEMP_KEY" \
  -d "$PAYLOAD" >"$WORK_DIR/idem2.json" &
PID2=$!
wait "$PID1" "$PID2"
python3 -c '
import json, sys
a = json.load(open(sys.argv[1]))
b = json.load(open(sys.argv[2]))
assert "sessionTypeId" in a and a["sessionTypeId"] == b["sessionTypeId"], f"Idempotent collision: {a} vs {b}"
print("[C4-COMPOSE] Fault 1 PASS: duplicate idempotent command returned identical sessionTypeId", a["sessionTypeId"])
' "$WORK_DIR/idem1.json" "$WORK_DIR/idem2.json"

# FAULT 2: PostgreSQL container restart mid-operation
echo "[C4-COMPOSE] Fault 2: Restarting PostgreSQL mid-operation..."
dc restart postgres
wait_ready
ME_AFTER_PG="$(curl -sk -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "https://127.0.0.1:$HTTPS_PORT/api/v1/me")"
test "$ME_AFTER_PG" = "200"
echo "[C4-COMPOSE] Fault 2 PASS: Backend reconnected cleanly after PostgreSQL restart (GET /me = 200)."

# FAULT 3: Graceful Backend SIGTERM & restart
echo "[C4-COMPOSE] Fault 3: Graceful Backend restart (SIGTERM drain)..."
dc restart backend
wait_ready
ME_AFTER_BE="$(curl -sk -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "https://127.0.0.1:$HTTPS_PORT/api/v1/me")"
test "$ME_AFTER_BE" = "200"
echo "[C4-COMPOSE] Fault 3 PASS: Backend recovered cleanly after graceful SIGTERM restart (GET /me = 200)."

# FAULT 4: Rate-limit saturation (throttler triggers 429 cleanly without crashing backend)
echo "[C4-COMPOSE] Fault 4: Rate-limit saturation check..."
SAW_429=0
for i in $(seq 1 30); do
  rc="$(curl -sk -o /dev/null -w '%{http_code}' -X POST "https://127.0.0.1:$HTTPS_PORT/api/v1/auth/login" \
    -H "Content-Type: application/json" \
    -d '{"email":"rate-limit-test@staging.local","password":"wrong-password-12345"}')"
  if [ "$rc" = "429" ]; then
    SAW_429=1
    break
  fi
done
test "$SAW_429" = "1"
test "$(curl -sk -o /dev/null -w '%{http_code}' "https://127.0.0.1:$HTTPS_PORT/api/v1/health/ready")" = "200"
echo "[C4-COMPOSE] Fault 4 PASS: Throttler returned 429 under burst while backend stayed healthy."

# LOG SECRET LEAKAGE AUDIT
echo "[C4-COMPOSE] Auditing container logs for secret leakage..."
LOGS="$(dc logs --no-color 2>&1 || true)"
for secret in "$PG_PASS" "$API_PASS" "$AUTH_KEY" "$DELIVERY_KEY" "$CSRF_KEY" "$ADMIN_PASS"; do
  if printf '%s' "$LOGS" | grep -Fq "$secret"; then
    echo "[C4-COMPOSE] FAIL: Secret leaked into container logs!"
    exit 1
  fi
done
echo "[C4-COMPOSE] PASS: Zero secrets leaked in Compose container logs; all runtime fault injections passed."
