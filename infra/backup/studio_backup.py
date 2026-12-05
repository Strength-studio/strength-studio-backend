#!/usr/bin/env python3
"""Encrypted PostgreSQL backup and restore tool for Strength Studio.

Supports three explicit scopes:
- DISPOSABLE_TEST_ONLY (default): loopback `studio_*test_*` disposable rehearsal databases.
- STAGING_OPERATIONAL (opt-in via STUDIO_BACKUP_SCOPE=staging & APP_ENV=staging):
  explicitly authorized staging databases verified by STUDIO_BACKUP_EXPECTED_DB and live
  server-side `SELECT current_database()`.
- PRODUCTION_OPERATIONAL (triple-gated opt-in via STUDIO_BACKUP_SCOPE=production,
  APP_ENV=production, and STUDIO_BACKUP_PRODUCTION_CONFIRMED=true):
  explicitly authorized production databases verified by STUDIO_BACKUP_EXPECTED_DB and live
  server-side `SELECT current_database()`, refusing test/staging DB names and refusing
  in-place overwrites during restore verification.
"""
import argparse
from contextlib import contextmanager
import datetime
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import signal
import stat
import subprocess
import tempfile
import threading
from pathlib import Path
from urllib.parse import unquote, urlsplit

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

MAGIC = b'STUDIOBK1'
SCOPE_TEST = 'DISPOSABLE_TEST_ONLY'
SCOPE_STAGING = 'STAGING_OPERATIONAL'
SCOPE_PRODUCTION = 'PRODUCTION_OPERATIONAL'
PROD_TOKEN_RE = re.compile(r'(^|[._-])(prod|production|live)([._-]|$)', re.IGNORECASE)
NON_PROD_TOKEN_RE = re.compile(r'(^|_)(staging|test|dev|local)(_|$)', re.IGNORECASE)
STAGING_DB_RE = re.compile(r'^[a-z0-9_]+$')
STAGING_TOKEN_RE = re.compile(r'(^|_)staging(_|$)')
STAGING_HOSTS = {'localhost', '127.0.0.1', 'postgres', 'studio-postgres'}


def resolve_scope():
    raw = os.environ.get('STUDIO_BACKUP_SCOPE', 'test').strip().lower()
    if raw in ('', 'test', 'disposable_test_only'):
        return SCOPE_TEST
    if raw in ('staging', 'staging_operational'):
        app_env = os.environ.get('APP_ENV', '').strip().lower()
        if app_env != 'staging':
            raise ValueError('STAGING_OPERATIONAL backup scope requires APP_ENV=staging')
        return SCOPE_STAGING
    if raw in ('production', 'production_operational'):
        app_env = os.environ.get('APP_ENV', '').strip().lower()
        confirmed = os.environ.get('STUDIO_BACKUP_PRODUCTION_CONFIRMED', '').strip().lower()
        if app_env != 'production' or confirmed != 'true':
            raise ValueError(
                'PRODUCTION_OPERATIONAL backup scope requires APP_ENV=production and STUDIO_BACKUP_PRODUCTION_CONFIRMED=true'
            )
        return SCOPE_PRODUCTION
    raise ValueError('Unsupported STUDIO_BACKUP_SCOPE')


def validate_staging_db_name(name, label='database'):
    if not name or not STAGING_DB_RE.fullmatch(name):
        raise ValueError(f'Invalid staging {label} name')
    if PROD_TOKEN_RE.search(name):
        raise ValueError(f'Refused production-like {label} name')
    if not STAGING_TOKEN_RE.search(name):
        raise ValueError(f'Staging {label} name must explicitly contain a staging segment')


def validate_production_db_name(name, label='database'):
    if not name or not STAGING_DB_RE.fullmatch(name):
        raise ValueError(f'Invalid production {label} name')
    if NON_PROD_TOKEN_RE.search(name):
        raise ValueError(f'Refused non-production {label} name in production scope')


def is_local_or_private_docker_host(host):
    if host in STAGING_HOSTS:
        return True
    try:
        return ipaddress.ip_address(host) in ipaddress.ip_network('172.16.0.0/12')
    except ValueError:
        return False


def source_env(database=None):
    scope = resolve_scope()
    u = urlsplit(os.environ.get('STUDIO_BACKUP_DATABASE_URL', ''))
    name = unquote(u.path.lstrip('/'))
    host = (u.hostname or '').strip()
    if u.scheme not in ('postgres', 'postgresql') or not host:
        raise ValueError('A valid PostgreSQL STUDIO_BACKUP_DATABASE_URL is required')

    if scope == SCOPE_TEST:
        if host not in ('localhost', '127.0.0.1') or not re.fullmatch(
            r'studio_[a-z0-9_]*test_[a-z0-9]+', name
        ):
            raise ValueError(
                'Only an explicitly configured disposable loopback studio test database is allowed'
            )
    elif scope == SCOPE_STAGING:
        expected_db = os.environ.get('STUDIO_BACKUP_EXPECTED_DB', '').strip()
        validate_staging_db_name(expected_db, 'STUDIO_BACKUP_EXPECTED_DB')
        validate_staging_db_name(name, 'source database')
        if name != expected_db:
            raise ValueError('STUDIO_BACKUP_DATABASE_URL database does not match STUDIO_BACKUP_EXPECTED_DB')
        if PROD_TOKEN_RE.search(host):
            raise ValueError('Production-like database host is refused')
        allow_remote = os.environ.get('STUDIO_BACKUP_ALLOW_REMOTE_STAGING_HOST', '').strip().lower() == 'true'
        if host not in STAGING_HOSTS and not allow_remote:
            raise ValueError(
                'Staging backup host must be loopback or local compose postgres unless explicitly allowed'
            )
    else:
        expected_db = os.environ.get('STUDIO_BACKUP_EXPECTED_DB', '').strip()
        validate_production_db_name(expected_db, 'STUDIO_BACKUP_EXPECTED_DB')
        validate_production_db_name(name, 'source database')
        if name != expected_db:
            raise ValueError('STUDIO_BACKUP_DATABASE_URL database does not match STUDIO_BACKUP_EXPECTED_DB')
        allow_remote = os.environ.get('STUDIO_BACKUP_ALLOW_REMOTE_PRODUCTION_HOST', '').strip().lower() == 'true'
        if not is_local_or_private_docker_host(host) and not allow_remote:
            raise ValueError(
                'Production backup host must be loopback, compose postgres, or private Docker bridge unless explicitly allowed'
            )

    app_name = (
        'studio-backup-production'
        if scope == SCOPE_PRODUCTION
        else 'studio-backup-staging'
        if scope == SCOPE_STAGING
        else 'studio-backup-rehearsal'
    )
    env = {
        **os.environ,
        'PGHOST': host,
        'PGPORT': str(u.port or 5432),
        'PGUSER': unquote(u.username or ''),
        'PGPASSWORD': unquote(u.password or ''),
        'PGDATABASE': database or name,
        'PGAPPNAME': app_name,
    }
    if os.environ.get('STUDIO_BACKUP_PG_LIBRARY_PATH'):
        env['LD_LIBRARY_PATH'] = (
            os.environ['STUDIO_BACKUP_PG_LIBRARY_PATH'] + ':' + env.get('LD_LIBRARY_PATH', '')
        )
    return env, name


def key():
    p = Path(os.environ.get('STUDIO_BACKUP_KEY_FILE', ''))
    if not p.is_file() or stat.S_IMODE(p.stat().st_mode) & 0o077:
        raise ValueError('A private external 32-byte key file is required')
    data = p.read_bytes()
    if len(data) != 32:
        raise ValueError('Backup key must have exactly 32 bytes')
    return data


def run(args, env, **kwargs):
    result = subprocess.run(args, env=env, stderr=subprocess.PIPE, **kwargs)
    if result.returncode:
        raise RuntimeError(
            'PostgreSQL backup/restore command failed; credentials and raw tool output are withheld'
        )
    return result


def verify_live_database_identity(env, expected_name):
    actual = (
        run(
            ['psql', '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', 'SELECT current_database()'],
            env,
            stdout=subprocess.PIPE,
        )
        .stdout.decode('utf-8', errors='replace')
        .strip()
    )
    if actual != expected_name:
        raise ValueError('Live PostgreSQL current_database() does not match expected target')
    return actual


@contextmanager
def exported_snapshot(env):
    """Keep one read-only snapshot alive for pg_dump and its integrity metrics."""
    process = subprocess.Popen(
        ['psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
        env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, text=True,
    )
    try:
        process.stdin.write('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSELECT pg_export_snapshot();\n')
        process.stdin.flush()
        snapshot = process.stdout.readline().strip()
        # PostgreSQL-issued snapshot IDs only; never interpolate arbitrary SQL.
        if not re.fullmatch(r'[0-9A-Fa-f]+-[0-9A-Fa-f]+-[0-9]+', snapshot):
            raise RuntimeError('Unable to establish consistent backup snapshot')
        yield snapshot
    finally:
        # Closing stdin ends the transaction even when dump, encryption, or metrics fail.
        try:
            process.stdin.close()
        except OSError:
            pass
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        process.stdout.close()


def snapshot_query(env, sql, snapshot=None):
    if snapshot is not None:
        if not re.fullmatch(r'[0-9A-Fa-f]+-[0-9A-Fa-f]+-[0-9]+', snapshot):
            raise ValueError('Invalid backup snapshot')
        sql = (
            "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; "
            f"SET TRANSACTION SNAPSHOT '{snapshot}'; {sql}; ROLLBACK;"
        )
    return json.loads(
        run(['psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', sql], env, stdout=subprocess.PIPE).stdout
    )


def pre_schema_mode():
    value = os.environ.get('STUDIO_BACKUP_PRE_SCHEMA', 'false')
    if value not in ('true', 'false'):
        raise ValueError('STUDIO_BACKUP_PRE_SCHEMA must be explicit true or false')
    return value == 'true'


def empty_schema_counts(env, snapshot=None):
    result = snapshot_query(env, "SELECT jsonb_build_object('preSchemaUserObjects', "
        "(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema') + "
        "(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema') + "
        "(SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema'))", snapshot)
    if result != {'preSchemaUserObjects': 0}:
        raise ValueError('Pre-schema backup/restore requires a proven empty database; use the matching application backup tool for existing data')
    return result


def counts(env, snapshot=None):
    if pre_schema_mode():
        return empty_schema_counts(env, snapshot)
    sql = (
        "SELECT jsonb_object_agg(name,total) FROM ("
        "SELECT 'users' name,count(*) total FROM app_user UNION ALL "
        "SELECT 'purchases' name,count(*) total FROM purchase UNION ALL "
        "SELECT 'payments' name,count(*) total FROM payment UNION ALL "
        "SELECT 'authorizations' name,count(*) total FROM payment_authorization UNION ALL "
        "SELECT 'allocations' name,count(*) total FROM payment_allocation UNION ALL "
        "SELECT 'memberships' name,count(*) total FROM membership UNION ALL "
        "SELECT 'bookings' name,count(*) total FROM booking UNION ALL "
        "SELECT 'attendance_revisions' name,count(*) total FROM attendance_revision UNION ALL "
        "SELECT 'attendance_disputes' name,count(*) total FROM attendance_dispute UNION ALL "
        "SELECT 'attendance_policy_versions' name,count(*) total FROM attendance_policy_version UNION ALL "
        "SELECT 'attendance_batches' name,count(*) total FROM attendance_batch UNION ALL "
        "SELECT 'attendance_batch_results' name,count(*) total FROM attendance_batch_result UNION ALL "
        "SELECT 'attendance_reminders' name,count(*) total FROM attendance_reminder UNION ALL "
        "SELECT 'attendance_policy_events' name,count(*) total FROM attendance_policy_event UNION ALL "
        "SELECT 'attendance_evidence' name,count(*) total FROM attendance_evidence UNION ALL "
        "SELECT 'attendance_evidence_bytes' name,COALESCE(sum(octet_length(content)),0) total FROM attendance_evidence UNION ALL "
        "SELECT 'attendance_verifications' name,count(*) total FROM attendance_verification UNION ALL "
        "SELECT 'entitlement_entries' name,count(*) total FROM entitlement_entry UNION ALL "
        "SELECT 'finance_entries' name,count(*) total FROM finance_entry UNION ALL "
        "SELECT 'credit_lots' name,count(*) total FROM credit_lot UNION ALL "
        "SELECT 'refund_cases' name,count(*) total FROM refund_case UNION ALL "
        "SELECT 'operational_exports' name,count(*) total FROM operational_export UNION ALL "
        "SELECT 'notification_outbox' name,count(*) total FROM notification_outbox UNION ALL "
        "SELECT 'notification_inbox' name,count(*) total FROM notification_inbox UNION ALL "
        "SELECT 'commission_distributions' name,count(*) total FROM commission_private.distribution UNION ALL "
        "SELECT 'commission_revisions' name,count(*) total FROM commission_private.distribution_revision UNION ALL "
        "SELECT 'commission_payments' name,count(*) total FROM commission_private.payment UNION ALL "
        "SELECT 'commission_reversals' name,count(*) total FROM commission_private.payment_reversal UNION ALL "
        "SELECT 'account_deletion_requests' name,count(*) total FROM account_deletion_request UNION ALL "
        "SELECT 'account_deletion_acknowledgements' name,count(*) total FROM account_deletion_acknowledgement UNION ALL "
        "SELECT 'audit' name,count(*) total FROM audit_log UNION ALL "
        "SELECT 'migrations' name,count(*) total FROM _prisma_migrations)x"
    )
    return snapshot_query(env, sql, snapshot)


def totals(env, snapshot=None):
    if pre_schema_mode():
        return {'preSchema': True}
    sql = (
        "SELECT jsonb_build_object("
        "'evidenceContentHashesValid',(SELECT COALESCE(bool_and(encode(sha256(content),'hex')=content_hash),true) FROM attendance_evidence),"
        "'ledgerUnits',(SELECT COALESCE(sum(units),0)::text FROM entitlement_entry),"
        "'netSettlement',(SELECT COALESCE(sum(settlement_delta),0)::text FROM financial_posting),"
        "'receivable',(SELECT COALESCE(sum(outstanding_amount),0)::text FROM purchase_position),"
        "'credit',(SELECT COALESCE(sum(balance_amount),0)::text FROM credit_position),"
        "'commissionAssigned',(SELECT coalesce(sum(v.amount),0)::text FROM commission_private.distribution d CROSS JOIN LATERAL(SELECT amount FROM commission_private.distribution_revision r WHERE r.distribution_id=d.id ORDER BY revision DESC LIMIT 1)v),"
        "'commissionPaid',(SELECT coalesce(sum(p.amount),0)::text FROM commission_private.payment p WHERE NOT EXISTS(SELECT 1 FROM commission_private.payment_reversal r WHERE r.payment_id=p.id)))"
    )
    return snapshot_query(env, sql, snapshot)


def sanitize_restored_database(env):
    # ADV-08 / RE-E-02: Revoke all active sessions, consume all unconsumed auth_tokens
    # (including sessionless PASSWORD_RESET / recovery tokens), revoke all open
    # onboarding_challenge rows (SETUP, EMAIL, PASSWORD), pause queued notifications,
    # and wipe pending onboarding/recovery delivery ciphertexts.
    sql = (
        "WITH "
        "s AS (UPDATE public.auth_session SET revoked_at = clock_timestamp() WHERE revoked_at IS NULL RETURNING 1), "
        "t AS (UPDATE public.auth_token SET consumed_at = clock_timestamp() WHERE consumed_at IS NULL RETURNING 1), "
        "c AS (UPDATE public.onboarding_challenge SET revoked_at = clock_timestamp() WHERE consumed_at IS NULL AND revoked_at IS NULL RETURNING 1), "
        "n AS (UPDATE public.notification_outbox SET state = 'PAUSED', lease_id = NULL, lease_until = NULL WHERE state IN ('PENDING', 'LEASED') RETURNING 1), "
        "o AS (UPDATE public.onboarding_delivery SET ciphertext = NULL, lease_id = NULL, lease_until = NULL, failed_at = clock_timestamp() WHERE accepted_at IS NULL AND failed_at IS NULL RETURNING 1), "
        "r AS (UPDATE public.recovery_delivery SET ciphertext = NULL, lease_id = NULL, lease_until = NULL, failed_at = clock_timestamp() WHERE accepted_at IS NULL AND failed_at IS NULL RETURNING 1) "
        "SELECT jsonb_build_object("
        "'revokedSessions', (SELECT count(*) FROM s), "
        "'consumedTokens', (SELECT count(*) FROM t), "
        "'revokedOnboardingChallenges', (SELECT count(*) FROM c), "
        "'pausedNotifications', (SELECT count(*) FROM n), "
        "'failedOnboardingDeliveries', (SELECT count(*) FROM o), "
        "'failedRecoveryDeliveries', (SELECT count(*) FROM r))"
    )
    return json.loads(
        run(['psql', '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', sql], env, stdout=subprocess.PIPE).stdout
    )


def manifest_mac(secret, manifest):
    subkey = hmac.new(secret, b'studio-backup-manifest-key-v1', hashlib.sha256).digest()
    payload = json.dumps(
        {k: v for k, v in manifest.items() if k != 'manifestMac'},
        sort_keys=True,
        separators=(',', ':'),
    ).encode()
    return hmac.new(subkey, payload, hashlib.sha256).hexdigest()


def backup(directory):
    scope = resolve_scope()
    env, name = source_env()
    secret = key()
    verify_live_database_identity(env, name)
    if pre_schema_mode():
        empty_schema_counts(env)

    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    if stat.S_IMODE(directory.stat().st_mode) & 0o077:
        raise ValueError('Backup directory must be private')

    stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    archive = directory / f'studio-{stamp}-{secrets.token_hex(6)}.bak.gcm'
    nonce = secrets.token_bytes(12)
    encrypt = Cipher(algorithms.AES(secret), modes.GCM(nonce)).encryptor()
    encrypt.authenticate_additional_data(MAGIC)
    with exported_snapshot(env) as snapshot:
        process = subprocess.Popen(
            ['pg_dump', '--format=custom', '--no-owner', f'--snapshot={snapshot}'],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        )
        # ADV-15: Stream SHA-256 while encrypting so backup never buffers the full archive in RAM.
        sha = hashlib.sha256()
        with os.fdopen(os.open(archive, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as out:
            header = MAGIC + nonce
            out.write(header)
            sha.update(header)
            while True:
                chunk = process.stdout.read(65536)
                if not chunk:
                    break
                encrypted = encrypt.update(chunk)
                out.write(encrypted)
                sha.update(encrypted)
            process.stdout.close()
            if process.wait() != 0:
                raise RuntimeError('pg_dump failed; the incomplete encrypted artifact must be retained for review')
            tail = encrypt.finalize()
            out.write(tail)
            sha.update(tail)
            out.write(encrypt.tag)
            sha.update(encrypt.tag)
            out.flush()
            os.fsync(out.fileno())

        manifest = {
            'version': 1,
            'createdAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'database': name,
            'archive': archive.name,
            'sha256': sha.hexdigest(),
            'encryption': 'AES-256-GCM',
            'countsAfterDump': counts(env, snapshot),
            'integrityTotalsAfterDump': totals(env, snapshot),
            'scope': scope,
            'preSchema': pre_schema_mode(),
        }
    manifest['manifestMac'] = manifest_mac(secret, manifest)
    m = Path(str(archive) + '.json')
    with os.fdopen(os.open(m, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as f:
        json.dump(manifest, f, indent=2)
        f.write('\n')
    return {'archive': str(archive), 'manifest': str(m), 'scope': scope, 'database': name}


@contextmanager
def defer_restore_interrupt():
    """Replay SIGINT after CREATE ownership is recorded, so finally can clean up."""
    # Python delivers signal handlers on the main thread. A background caller
    # cannot install a handler and cannot receive KeyboardInterrupt here.
    if threading.current_thread() is not threading.main_thread():
        yield
        return
    previous = signal.getsignal(signal.SIGINT)
    pending = None

    def remember(signum, frame):
        nonlocal pending
        pending = (signum, frame)

    signal.signal(signal.SIGINT, remember)
    try:
        yield
    finally:
        signal.signal(signal.SIGINT, previous)
        if pending is not None and previous != signal.SIG_IGN:
            if callable(previous):
                previous(*pending)
            else:
                raise KeyboardInterrupt


def restore(archive, target_db=None, keep_target=False, post_restore_sanitize=False):
    scope = resolve_scope()
    env, source_name = source_env()
    secret = key()
    archive = Path(archive)
    manifest = json.loads(Path(str(archive) + '.json').read_text())

    if not hmac.compare_digest(str(manifest.get('manifestMac', '')), manifest_mac(secret, manifest)):
        raise ValueError('Manifest authentication failed')
    pre_schema = pre_schema_mode()
    if manifest.get('preSchema', False) is not pre_schema:
        raise ValueError('Explicit pre-schema restore mode must match the authenticated manifest')
    file_size = archive.stat().st_size
    header_len = len(MAGIC) + 12
    if (
        manifest.get('scope') != scope
        or manifest.get('version') != 1
        or file_size < header_len + 16
    ):
        raise ValueError('Archive manifest/integrity mismatch')

    if scope == SCOPE_TEST:
        if target_db is not None or keep_target:
            raise ValueError('Disposable test scope cannot specify --target-db or --keep-target')
        target = 'studio_restore_test_' + secrets.token_hex(8)
    elif scope == SCOPE_STAGING:
        if keep_target and not post_restore_sanitize:
            raise ValueError('Retaining a restored staging database requires --post-restore-sanitize')
        if target_db is not None:
            validate_staging_db_name(target_db, '--target-db')
            if target_db == source_name:
                raise ValueError('Refusing to restore in-place over the active source database')
            target = target_db
        else:
            target = 'studio_restore_staging_' + secrets.token_hex(8)
    else:
        if keep_target and not post_restore_sanitize:
            raise ValueError('Retaining a restored production database requires --post-restore-sanitize')
        if target_db is not None:
            if not STAGING_DB_RE.fullmatch(target_db):
                raise ValueError('Invalid production restore --target-db name')
            if target_db == source_name:
                raise ValueError('Refusing to restore in-place over the active production database')
            target = target_db
        else:
            target = 'studio_restore_verify_' + secrets.token_hex(8)

    # Bound the authenticated in-memory restore buffer before allocation or target creation.
    # A larger limit requires an explicitly reviewed recovery-host memory budget.
    max_restore_raw = os.environ.get('STUDIO_RESTORE_MAX_BYTES', '1073741824')
    if not re.fullmatch(r'[1-9][0-9]{0,11}', max_restore_raw):
        raise ValueError('Invalid STUDIO_RESTORE_MAX_BYTES')
    if file_size > int(max_restore_raw):
        raise ValueError('Archive exceeds configured restore memory limit; use an approved recovery budget')

    # RE-E-L04 / F-21: Stream-read ciphertext in 64 KiB chunks and decrypt in-place via
    # update_into() into a single pre-allocated bytearray (~1.01x peak RAM vs ~5.0x with
    # read_bytes() + slice copy), completing BOTH SHA-256 and AES-256-GCM tag verification
    # entirely in memory BEFORE any plaintext touches disk or any target DB is created.
    ct_len = file_size - header_len - 16
    sha = hashlib.sha256()
    with open(archive, 'rb') as fh:
        header = fh.read(header_len)
        if len(header) != header_len or not header.startswith(MAGIC):
            raise ValueError('Archive manifest/integrity mismatch')
        nonce = header[len(MAGIC) :]
        fh.seek(-16, os.SEEK_END)
        tag = fh.read(16)
        if len(tag) != 16:
            raise ValueError('Archive manifest/integrity mismatch')
        fh.seek(header_len)
        decrypt = Cipher(algorithms.AES(secret), modes.GCM(nonce, tag)).decryptor()
        decrypt.authenticate_additional_data(MAGIC)
        sha.update(header)
        plaintext_buf = bytearray(ct_len + 16)
        out_mv = memoryview(plaintext_buf)
        written = 0
        remaining = ct_len
        while remaining > 0:
            chunk = fh.read(min(65536, remaining))
            if not chunk:
                raise ValueError('Archive manifest/integrity mismatch')
            sha.update(chunk)
            written += decrypt.update_into(chunk, out_mv[written:])
            remaining -= len(chunk)
        sha.update(tag)
        if not hmac.compare_digest(sha.hexdigest(), str(manifest.get('sha256', ''))):
            del out_mv, plaintext_buf
            raise ValueError('Archive manifest/integrity mismatch')
        tail = decrypt.finalize()
        if tail:
            out_mv[written : written + len(tail)] = tail
            written += len(tail)

    created = False
    verified_ok = False
    control = {**env, 'PGDATABASE': 'postgres'}
    with tempfile.TemporaryDirectory(prefix='studio-restore-') as temp:
        plain = Path(temp) / 'verified.dump'
        with os.fdopen(os.open(plain, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as out:
            out.write(out_mv[:written])
        del out_mv, plaintext_buf
        # No restore or database creation occurs before authentication succeeds.
        try:
            # Defer the parent's Ctrl-C through the acknowledgement/ownership gap.
            # The child must survive terminal group SIGINT until CREATE reports back.
            with defer_restore_interrupt():
                run(
                    ['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-c', f'CREATE DATABASE "{target}"'],
                    control,
                    stdout=subprocess.DEVNULL,
                    start_new_session=True,
                )
                created = True
            restored = {**env, 'PGDATABASE': target}
            run(
                ['pg_restore', '--exit-on-error', '--no-owner', '--dbname', target, str(plain)],
                restored,
                stdout=subprocess.DEVNULL,
            )
            actual = counts(restored)
            if actual != manifest['countsAfterDump']:
                raise ValueError(
                    'Restored source counts differ; investigate concurrent fixture writes or corruption'
                )
            actual_totals = totals(restored)
            if actual_totals != manifest['integrityTotalsAfterDump']:
                raise ValueError('Restored ledger/financial totals differ')
            if not pre_schema:
                acl = run(
                    [
                        'psql',
                        '-X',
                        '-A',
                        '-t',
                        '-v',
                        'ON_ERROR_STOP=1',
                        '-c',
                        "SELECT NOT has_schema_privilege('studio_api','commission_private','USAGE') AND NOT has_schema_privilege('studio_reporting','commission_private','USAGE') AND NOT has_schema_privilege('studio_worker','commission_private','USAGE') AND NOT has_function_privilege('studio_reporting','public.studio_commission_read(uuid,uuid,uuid,integer,uuid)','EXECUTE') AND NOT has_function_privilege('studio_worker','public.studio_commission_write(uuid,text,uuid,integer,jsonb,uuid,uuid)','EXECUTE') AND bool_and(NOT has_table_privilege('studio_api',name,'UPDATE')AND NOT has_table_privilege('studio_api',name,'DELETE'))FROM(VALUES('account_deletion_request'),('account_deletion_acknowledgement'),('entitlement_entry'),('finance_entry'),('operational_export'),('audit_log'),('attendance_revision'),('attendance_verification'),('attendance_policy_version'),('attendance_policy_event'),('attendance_dispute'),('attendance_evidence'),('attendance_batch'),('attendance_batch_result'))x(name)",
                    ],
                    restored,
                    stdout=subprocess.PIPE,
                ).stdout.strip()
                if acl != b't':
                    raise ValueError('Restored runtime append-only privileges differ')

            sanitized = ({'preSchemaVerifiedEmpty': True} if pre_schema else sanitize_restored_database(restored)) if post_restore_sanitize else None
            status = (
                'VERIFIED_PRE_SCHEMA_RESTORE' if pre_schema else
                'VERIFIED_PRODUCTION_RESTORE'
                if scope == SCOPE_PRODUCTION
                else 'VERIFIED_STAGING_RESTORE'
                if scope == SCOPE_STAGING
                else 'VERIFIED_TEST_RESTORE'
            )
            result = {
                'status': status,
                'database': target,
                'retained': bool(keep_target),
                'counts': actual,
                'integrityTotals': actual_totals,
                'runtimeAppendOnlyVerified': True,
                'scope': scope,
            'preSchema': pre_schema_mode(),
            }
            if sanitized is not None:
                result['sanitized'] = sanitized
            # ADV-07: Only mark verified_ok after restore, parity, ACL, and sanitization all succeed.
            verified_ok = True
            return result
        finally:
            if created and (not keep_target or not verified_ok):
                run(
                    ['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-c', f'DROP DATABASE "{target}" WITH (FORCE)'],
                    control,
                    stdout=subprocess.DEVNULL,
                )


def retention(directory, require_mac=None):
    scope = resolve_scope()
    key_file_set = bool(os.environ.get('STUDIO_BACKUP_KEY_FILE', '').strip())
    verify_mac = (
        require_mac
        if require_mac is not None
        else (scope in (SCOPE_STAGING, SCOPE_PRODUCTION) or key_file_set)
    )
    secret = key() if verify_mac else None
    entries = []
    for path in Path(directory).glob('studio-*.bak.gcm.json'):
        data = json.loads(path.read_text())
        if data.get('scope') != scope:
            continue
        if verify_mac:
            if not hmac.compare_digest(str(data.get('manifestMac', '')), manifest_mac(secret, data)):
                raise ValueError('Manifest authentication failed during retention evaluation')
        entries.append((datetime.datetime.fromisoformat(data['createdAt']), data['archive']))
    entries.sort(reverse=True)
    keep = set()
    names = ('STUDIO_BACKUP_RETAIN_DAILY', 'STUDIO_BACKUP_RETAIN_WEEKLY', 'STUDIO_BACKUP_RETAIN_MONTHLY')
    raw = [os.environ.get(name, '').strip() for name in names]
    configured = any(raw)
    if configured and (not all(re.fullmatch(r'[0-9]{1,4}', value) for value in raw) or not any(int(value) for value in raw)):
        raise ValueError('Retention preview requires three explicit nonnegative budgets and at least one retained period')
    budgets = [int(value) for value in raw] if configured else [30, 12, 12]
    for budget, group in zip(budgets, [lambda d: d.date(), lambda d: d.isocalendar()[:2], lambda d: (d.year, d.month)]):
        seen = set()
        for date, name in entries:
            k = group(date)
            if k not in seen and len(seen) < budget:
                seen.add(k)
                keep.add(name)
    return {
        'mode': 'DRY_RUN_ONLY',
        'retain': sorted(keep),
        'wouldDelete': sorted(name for _, name in entries if name not in keep),
        'policy': f'{budgets[0]} daily / {budgets[1]} weekly / {budgets[2]} monthly',
        'ownerConfigurationSupplied': configured,
        'scope': scope,
        'macVerified': bool(verify_mac),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest='command', required=True)
    sub.add_parser('backup').add_argument('--directory', required=True)
    rp = sub.add_parser('restore')
    rp.add_argument('--archive', required=True)
    rp.add_argument('--target-db', default=None)
    rp.add_argument('--keep-target', action='store_true')
    rp.add_argument('--post-restore-sanitize', action='store_true')
    ret = sub.add_parser('retention')
    ret.add_argument('--directory', required=True)
    a = p.parse_args()
    try:
        if a.command == 'backup':
            result = backup(a.directory)
        elif a.command == 'restore':
            result = restore(
                a.archive,
                target_db=a.target_db,
                keep_target=a.keep_target,
                post_restore_sanitize=a.post_restore_sanitize,
            )
        else:
            result = retention(a.directory)
        print(json.dumps(result))
    except Exception as exc:
        raise SystemExit(
            'Backup/restore failed: ' + type(exc).__name__ + ' (no credentials or provider text logged)'
        ) from None


if __name__ == '__main__':
    main()
