# Strength Studio — KVM1 installation, operations and recovery

This package is prepared for a dedicated Linux/systemd KVM1 budget of 1 vCPU,4GB RAM,50GB disk. These are configuration assumptions, not measurements of the owner's VPS. No commands in this document have been executed against a real VPS. Deployment, DNS/firewall changes, production data and device/store actions need separate owner authorization.

## Inputs the owner must supply

- An approved immutable release SHA, final domain, launch scope and the approved Attendance & Booking Policy v1 and audited Admin configuration for active session types/charging/cancellation. Commission computation/distribution remains unimplemented pending O-10; accept exclusion in writing or commission the separate workflow before launch. Do not turn a test's config flags into business approval.
- Owner-controlled first-Admin email and unique20–256-character passphrase delivered in a private file. Later recovery uses the mailbox; bootstrap cannot reset or overwrite any Admin.
- A provisioned dedicated host, current security patches, Docker Engine + Compose2.24.4 or newer, PostgreSQL17 client tools, Python3/venv, curl, openssl and Certbot. Install Docker using its maintained official instructions. Enable host service monitoring and Docker startup. Host access, SSH/Docker group membership and firewall rules belong to the infrastructure owner.
- SMTP account, verified sender/domain, correct hostname/port, credentials, SPF/DKIM/DMARC and provider delivery acceptance. Use465 for implicit TLS, or587 with STARTTLS and trusted certificate. Never set SMTP_ALLOW_INSECURE_LOCAL on the VPS. Test external recipients and inspect provider/inbox/bounce evidence before launch; local SMTP acceptance is not recipient delivery.
- Three distinct32-byte hex application keys; separate32-byte backup key; separate strong hex database passwords. Hex DB passwords avoid URI delimiter ambiguity. SMTP passwords containing `$` or `#` must be single-quoted in the env file for Compose; do not source/eval the file in a shell. Keep populated env, password, signing and backup keys out of Git and logs.
- Off-host encrypted backup destination, independent key escrow, retention/RPO/RTO policy, disk alerts and evidence from a restore rehearsal. The retention command is deliberately a dry-run and never deletes archives. Daily local copies alone do not meet disaster recovery; an owner-approved offsite transfer and retention operation must be commissioned before live use.

## Prepare an authorized host

Use a root-owned checkout at `/opt/strength-studio`, checked out at the approved SHA; retain the previous release checkout/images and private env snapshot. Copy `.env.production.example` to `/etc/strength-studio/production.env`, root-owned0600. Replace every placeholder. Set `STUDIO_RELEASE_ID` to the exact SHA; its value tags the runtime/migrator images so rollback can identify the previous images.

Generate keys locally on the authorized host using `openssl rand -hex 32` for each application key and `openssl rand 32 > /etc/strength-studio/backup.key` for the independent backup key. Set directories0700 and key0600. Do not paste secrets into chat or shell arguments/history. Enter the first-Admin passphrase in `/etc/strength-studio/first-admin-password` using a private editor; mode0600, with at most one final newline. Remove that file after a successful login and secure handover.

Create `/opt/strength-studio/.venv-backup` and install `infra/backup/requirements.txt` into it. Ensure matching PostgreSQL17 `psql`, `pg_dump` and `pg_restore` binaries are in the service's PATH. Install the three systemd files in `/etc/systemd/system/` and run daemon-reload. The backup service uses the root-owned EnvironmentFile and a Python argv-based wrapper; it never interpolates database passwords into shell code or argv.

Obtain the certificate only after DNS/domain control is approved and port80 is available. Initial issuance can use `certbot certonly --standalone --cert-name <domain> -d <domain>` before nginx starts. Set `PROD_LETSENCRYPT_DIR=/etc/letsencrypt`; both `live/` symlinks and their `archive/` targets are mounted read-only. The template expects the certificate name to equal `PROD_SERVER_NAME`. Keep the real private key root-readable only. Create the ACME webroot `/var/www/certbot` and set its exact path in the env file.

Workflow flags default **false**. Keep them false until the owner's relevant policy/delivery approval is recorded. `PRODUCTION_DEPLOYMENT_AUTHORIZED` and `PRODUCTION_BACKUP_VERIFIED_AT` are operator claims only; the app labels them as such and never treats their presence as runtime proof.

## First installation

From the approved checkout, validate configuration without dumping secrets to a shared terminal:

```sh
docker compose -f compose.production.yml --env-file /etc/strength-studio/production.env config --quiet
docker compose --profile maintenance -f compose.production.yml --env-file /etc/strength-studio/production.env build
docker compose -f compose.production.yml --env-file /etc/strength-studio/production.env up -d --wait postgres
docker compose -f compose.production.yml --env-file /etc/strength-studio/production.env run --rm migrate
```

`migrate` contains Prisma CLI + the exact committed34 migrations and uses owner credentials only in its one-off container. Runtime backend receives only `studio_api` credentials. On a fresh volume, the init script creates `studio_api`, `studio_reporting`, `studio_worker`; migrations install runtime grants. On an existing volume, changing the env password does not change the stored database role password: coordinate explicit role rotation and env replacement rather than repeatedly restarting.

Create the first Admin exactly once:

```sh
docker compose -f compose.production.yml --env-file /etc/strength-studio/production.env run --rm --user 0:0 \
  -v /etc/strength-studio/first-admin-password:/run/secrets/first-admin-password:ro \
  -e APP_ENV=production -e PRODUCTION_BOOTSTRAP_CONFIRMED=true \
  -e PRODUCTION_BOOTSTRAP_EXPECTED_DB=strength_studio \
  -e PRODUCTION_BOOTSTRAP_ADMIN_EMAIL=OWNER_CONTROLLED_EMAIL \
  -e PRODUCTION_BOOTSTRAP_PASSWORD_FILE=/run/secrets/first-admin-password \
  migrate node apps/backend/dist/production-bootstrap.js
systemctl enable --now strength-studio-production.service
```

If using a different `PROD_POSTGRES_DB`, pass that exact name to bootstrap. The command positively queries the live DB name, locks first-Admin creation, requires a private regular password file, writes one audited active Admin and refuses if any Admin exists. Owner confirmation includes control of the supplied mailbox; bootstrap is an offline trust ceremony, not an email-verification bypass exposed to users. It creates no synthetic clients, packages or receipts.

The systemd start runs migrations before launching the stack and waits for health. A migration/start failure fails the unit; inspect the redacted service result and schema state before retrying. Do not automatically deploy the previous application after an unknown migration failure. A failed migration can leave PostgreSQL running for diagnosis; it does not start a healthy application behind that failure.

Sign in through HTTPS. Confirm the secure/HttpOnly cookies, configure real studio/catalog/team policies through Admin UI, and verify all role-specific workflows with authorized test accounts before customer use. Registration is closed until Admin explicitly publishes its policy. Do not leave synthetic CI/bootstrap passwords in production.

## Runtime checks, certificates and restart

Run `bash scripts/ops/kvm1-healthcheck.sh`. Missing certificates or backup directories fail; missing swap/high memory are warnings. The script checks schema-aware `/health/ready`, container health, disk, certificates and recent archive+manifest presence. It does not authenticate a manifest or prove a restore/provider delivery.

Always restart the whole service using `systemctl restart strength-studio-production.service` for release/config changes. It stops services without deleting the volume, runs migrations and waits for health. Do not use `systemctl reload` as a deployment operation: no unsafe partial reload is provided. nginx resolves backend at startup, so a full restart also refreshes upstream DNS after recreated containers. Backend gets120s to drain the current bounded SMTP work; workers stop claiming further jobs. PostgreSQL disconnect occurs after worker shutdown.

After initial certificate issuance, switch the renewal authenticator to the webroot, e.g. `certbot reconfigure --cert-name <domain> --webroot -w /var/www/certbot`. Configure a successful-renewal deploy hook that runs `docker compose -f /opt/strength-studio/compose.production.yml --env-file /etc/strength-studio/production.env exec -T nginx nginx -s reload`. Verify the Certbot timer and `certbot renew --dry-run` on the authorized host. Do not restart services from an unverified downloaded hook.

Steady-state memory ceilings total2752MiB; the migrator is a maintenance profile and must run while app services are stopped for an upgrade. PostgreSQL+migrator peak ceilings total1792MiB. Image builds, restore memory and actual traffic are separate loads: do not build or restore concurrently with live peak usage on this1-vCPU host. Logs are bounded to50MB per service; monitor the backup/archive volume separately. No load/RAM capacity claim is implied by config validation. `prod_egress` permits outbound connectivity; it does not enforce SMTP-only destinations. The infrastructure owner must approve any host egress policy.

## Backups and recovery

Once production backup authorization/key/offsite policy are approved, run `systemctl start strength-studio-backup.service`, inspect its exit status, then enable `strength-studio-backup.timer`. It runs around00:15UTC/03:15Riyadh with up to5-minute jitter. Copy each AES-GCM archive together with its authenticated `.json` manifest off-host, storing the key separately. A copy job/retention/alerting failure must notify the named operator; no such provider integration is claimed by this repository.

The wrapper gets the actual internal PostgreSQL IP from the exact Compose container and constructs an encoded URL in the child's environment. It refuses unconfirmed or mismatched DB targets. No database port is published. Test the service as the root service user, including file access, disk limits and offsite transfer.

For a **separately authorized** restore rehearsal, load only the required backup variables into a private process environment using a safe environment-file runner (never shell-source production.env). Set all three production scope guards, exact expected source name, matching PG17 client, key and archive+manifest. Run:

```sh
python infra/backup/studio_backup.py restore --archive /private/path/studio-ARCHIVE.bak.gcm \
  --target-db studio_restore_verify_UNIQUE --keep-target --post-restore-sanitize
```

Use a lowercase unique target. Source and target must differ; existing targets are never overwritten. Authentication happens before creating a database; failure drops only the newly created target. Parity, financial totals, append-only ACLs and proof/session/outbox sanitation must pass before a retained target is accepted. Boot the app against that isolated restored DB with external delivery disabled, verify live pre-restore proof rejection and business totals, record evidence/RPO/RTO, then drop only the owned rehearsal target. A real production restore contains sensitive data: access, isolation and disposal require separate authorization and are not covered by the synthetic CI run.

A restore that sanitizes tokens preserves password hashes and business records while revoking prior sessions/proofs and pausing delivery. Re-enable workers only after reviewing pending jobs and provider state. SMTP is **at-least-once**: if a provider accepts DATA but the250 response is lost, a retry may duplicate email. Stable Message-ID, same proof and one-time token consumption prevent a second account/financial operation; Message-ID is not a provider deduplication guarantee.

## Upgrade failure and rollback

Before an approved upgrade: record current image SHA/env/schema, create and verify an encrypted backup, confirm off-host copy/key access, and identify compatible previous images. Stop the whole service. Update checkout and `STUDIO_RELEASE_ID`, build outside live traffic, then start the systemd service. Never run `down -v`, reset the data volume, auto-rewrite migration history or load a dump over the active database.

If the new application fails but migrations are backward-compatible, stop the service, restore the previous checkout/env/image SHA and start it with the already-applied forward schema. Prisma deploy must not attempt to undo newer migrations. Keep the new schema protections. If compatibility is not established or a migration failed partway, keep service stopped and have the authorized DB operator inspect/resolve the failed migration; no generic automatic down-migration is safe. When data recovery is necessary, restore to a new sanitized target, independently validate parity/ACLs/app startup, then perform a separately approved cutover and provider reconciliation. Keep the original volume intact until recovery is accepted.

Sources: [Docker profile activation](https://docs.docker.com/compose/how-tos/profiles/), [Compose startup/health ordering](https://docs.docker.com/compose/how-tos/startup-order/), [Certbot certificate lifecycle](https://eff-certbot.readthedocs.io/en/stable/using.html). These operational procedures still require actual host rehearsal and owner sign-off.


## Attendance policy v1 migration and rollback compatibility

The release adds migrations `20261204100000_attendance_policy_types` and `20261204101000_attendance_policy`, new enum outcomes and multiple immutable verification events per booking. Back up and rehearse the populated upgrade before deployment. Configure per-type minimums and charge/cancellation settings in Attendance before enabling production capture. Legacy pending submissions require correction/resubmission; migrations do not auto-verify or debit them.

**Pre-policy S18/E3 application images are not compatible rollback targets after this schema/data is adopted.** Keep a tested policy-compatible release image; inspect its `io.strength-studio.attendance-policy=ABP-v1` and schema label and independently test it against a restored candidate database. Labels alone do not establish compatibility. `/health/ready` now compares the executable's expected migration with the database marker and rejects mismatches. If no compatible image is qualified, stop the service or keep the current compatible build with attendance capture disabled while fixing forward. Do not delete new enum values, verification history or ledger rows to make an old binary start.

Private evidence bytes live in PostgreSQL, not a public upload directory. Only authenticated evidence routes accept up to 5 MiB (five files per dispute); unrelated API limits remain unchanged. Monitor database, encrypted archive size and free disk. Backup restore verifies the policy source counts, immutable ACLs and SHA-256 of evidence content. Approve retention/off-host handling and measure real RPO/RTO. Sanitizing credentials after restore preserves business records and private evidence; it is not anonymization and does not authorize use of customer data in a developer environment.

Push/SMS provider selection and transport integration remain open. Their stored preferences/jobs are not delivery evidence. Keep them visibly unavailable until commissioned and verified. Record real owner/provider/device acceptance alongside the immutable release; do not turn CI or configured flags into go-live authorization.
