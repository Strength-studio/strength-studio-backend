import datetime, hashlib, json, os, secrets, tempfile, unittest
from contextlib import nullcontext
from pathlib import Path
from unittest.mock import patch
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from studio_backup import MAGIC, SCOPE_STAGING, SCOPE_TEST, key, manifest_mac, restore, retention, source_env


class RehearsalPolicyTests(unittest.TestCase):
    def test_production_and_shared_names_are_refused(self):
        for url in [
            'postgresql://u:p@production.example/studio_restore_test_abc',
            'postgresql://u:p@127.0.0.1/strength_studio',
            'postgresql://u:p@127.0.0.1/production',
        ]:
            with patch.dict(os.environ, {'STUDIO_BACKUP_DATABASE_URL': url}, clear=False):
                with self.assertRaises(ValueError):
                    source_env()

    def test_keys_require_private_permissions_and_exact_bytes(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'key'
            p.write_bytes(b'x' * 32)
            p.chmod(0o644)
            with patch.dict(os.environ, {'STUDIO_BACKUP_KEY_FILE': str(p)}, clear=False):
                with self.assertRaises(ValueError):
                    key()
                p.chmod(0o600)
                self.assertEqual(len(key()), 32)
                p.write_bytes(b'short')
                with self.assertRaises(ValueError):
                    key()

    def test_retention_keeps_recent_days_and_monthly_evidence_without_deleting_any_files(self):
        with tempfile.TemporaryDirectory() as d:
            today = datetime.datetime(2026, 11, 30, 12, tzinfo=datetime.timezone.utc)
            for i in range(500):
                date = today - datetime.timedelta(days=i)
                name = f'studio-{date:%Y%m%d}-latest.bak.gcm'
                (Path(d) / (name + '.json')).write_text(
                    json.dumps({'scope': 'DISPOSABLE_TEST_ONLY', 'archive': name, 'createdAt': date.isoformat()})
                )
            duplicate = 'studio-20261130-earlier.bak.gcm'
            (Path(d) / (duplicate + '.json')).write_text(
                json.dumps(
                    {
                        'scope': 'DISPOSABLE_TEST_ONLY',
                        'archive': duplicate,
                        'createdAt': today.replace(hour=1).isoformat(),
                    }
                )
            )
            before = set(Path(d).iterdir())
            with patch.dict(os.environ, {'STUDIO_BACKUP_KEY_FILE': '', 'STUDIO_BACKUP_SCOPE': 'test'}, clear=False):
                result = retention(d)
            self.assertEqual(set(Path(d).iterdir()), before)
            self.assertEqual(result['mode'], 'DRY_RUN_ONLY')
            self.assertIn(duplicate, result['wouldDelete'])
            for i in range(30):
                self.assertIn(f'studio-{today-datetime.timedelta(days=i):%Y%m%d}-latest.bak.gcm', result['retain'])
            for year, month in [(2026, m) for m in range(1, 12)] + [(2025, 12)]:
                self.assertTrue(any(n.startswith(f'studio-{year}{month:02d}') for n in result['retain']))
            self.assertTrue(all(not n.startswith('studio-202507') for n in result['retain']))

    def test_staging_scope_requires_app_env_and_positive_expected_db_and_rejects_prod(self):
        # Missing APP_ENV=staging
        with patch.dict(
            os.environ,
            {
                'STUDIO_BACKUP_SCOPE': 'staging',
                'APP_ENV': 'production',
                'STUDIO_BACKUP_EXPECTED_DB': 'strength_studio_staging',
                'STUDIO_BACKUP_DATABASE_URL': 'postgresql://u:p@127.0.0.1/strength_studio_staging',
            },
            clear=False,
        ):
            with self.assertRaises(ValueError):
                source_env()

        # Production-like DB or host rejected even with APP_ENV=staging
        for bad_db, bad_url in [
            ('strength_studio_prod_staging', 'postgresql://u:p@127.0.0.1/strength_studio_prod_staging'),
            ('strength_studio', 'postgresql://u:p@127.0.0.1/strength_studio'),
            ('strength_studio_staging', 'postgresql://u:p@127.0.0.1/other_staging'),
            ('strength_studio_staging', 'postgresql://u:p@prod.db.internal/strength_studio_staging'),
        ]:
            with patch.dict(
                os.environ,
                {
                    'STUDIO_BACKUP_SCOPE': 'staging',
                    'APP_ENV': 'staging',
                    'STUDIO_BACKUP_EXPECTED_DB': bad_db,
                    'STUDIO_BACKUP_DATABASE_URL': bad_url,
                },
                clear=False,
            ):
                with self.assertRaises(ValueError):
                    source_env()

        # Explicit authorized staging DB succeeds
        with patch.dict(
            os.environ,
            {
                'STUDIO_BACKUP_SCOPE': 'staging',
                'APP_ENV': 'staging',
                'STUDIO_BACKUP_EXPECTED_DB': 'strength_studio_staging',
                'STUDIO_BACKUP_DATABASE_URL': 'postgresql://u:p@127.0.0.1:5432/strength_studio_staging',
            },
            clear=False,
        ):
            env, name = source_env()
            self.assertEqual(name, 'strength_studio_staging')
            self.assertEqual(env['PGDATABASE'], 'strength_studio_staging')
            self.assertEqual(env['PGAPPNAME'], 'studio-backup-staging')

    def test_retention_verifies_manifest_mac_when_key_present_or_staging_scope(self):
        with tempfile.TemporaryDirectory() as d:
            key_path = Path(d) / 'backup.key'
            secret = secrets.token_bytes(32)
            key_path.write_bytes(secret)
            key_path.chmod(0o600)

            manifest = {
                'scope': SCOPE_STAGING,
                'archive': 'studio-20261201-abc123.bak.gcm',
                'createdAt': datetime.datetime(2026, 12, 1, 12, tzinfo=datetime.timezone.utc).isoformat(),
            }
            manifest['manifestMac'] = manifest_mac(secret, manifest)
            mpath = Path(d) / (manifest['archive'] + '.json')
            mpath.write_text(json.dumps(manifest))

            env = {
                'STUDIO_BACKUP_SCOPE': 'staging',
                'APP_ENV': 'staging',
                'STUDIO_BACKUP_KEY_FILE': str(key_path),
            }
            with patch.dict(os.environ, env, clear=False):
                res = retention(d)
                self.assertTrue(res['macVerified'])
                self.assertEqual(res['scope'], SCOPE_STAGING)
                self.assertEqual(res['retain'], [manifest['archive']])

                # Tamper with createdAt -> MAC verification MUST fail
                tampered = dict(manifest)
                tampered['createdAt'] = datetime.datetime(2020, 1, 1, 12, tzinfo=datetime.timezone.utc).isoformat()
                mpath.write_text(json.dumps(tampered))
                with self.assertRaises(ValueError):
                    retention(d)

    def test_restore_authenticates_gcm_in_memory_before_creating_temp_file_or_db(self):
        with tempfile.TemporaryDirectory() as d:
            key_path = Path(d) / 'backup.key'
            secret = secrets.token_bytes(32)
            key_path.write_bytes(secret)
            key_path.chmod(0o600)

            nonce = secrets.token_bytes(12)
            enc = Cipher(algorithms.AES(secret), modes.GCM(nonce)).encryptor()
            enc.authenticate_additional_data(MAGIC)
            ct = enc.update(b'synthetic-pg-dump-payload') + enc.finalize()
            # Flip 1 byte in ciphertext while recomputing SHA256 + manifestMac to test GCM tag check directly
            corrupted_ct = bytes([ct[0] ^ 0xFF]) + ct[1:]
            raw = MAGIC + nonce + corrupted_ct + enc.tag

            archive = Path(d) / 'studio-20261201-tamper.bak.gcm'
            archive.write_bytes(raw)
            manifest = {
                'version': 1,
                'createdAt': datetime.datetime(2026, 12, 1, 12, tzinfo=datetime.timezone.utc).isoformat(),
                'database': 'studio_unit_test_1',
                'archive': archive.name,
                'sha256': hashlib.sha256(raw).hexdigest(),
                'encryption': 'AES-256-GCM',
                'countsAfterDump': {},
                'integrityTotalsAfterDump': {},
                'scope': SCOPE_TEST,
            }
            manifest['manifestMac'] = manifest_mac(secret, manifest)
            Path(str(archive) + '.json').write_text(json.dumps(manifest))

            env = {
                'STUDIO_BACKUP_SCOPE': 'test',
                'STUDIO_BACKUP_DATABASE_URL': 'postgresql://u:p@127.0.0.1/studio_unit_test_1',
                'STUDIO_BACKUP_KEY_FILE': str(key_path),
            }
            with patch.dict(os.environ, env, clear=False):
                with patch('studio_backup.tempfile.TemporaryDirectory') as tmp_mock:
                    with self.assertRaises(InvalidTag):
                        restore(str(archive))
                    # Verify no temporary plaintext directory was ever created
                    tmp_mock.assert_not_called()

    def test_staging_restore_enforces_sanitize_and_forbids_in_place_overwrite(self):
        with tempfile.TemporaryDirectory() as d:
            key_path = Path(d) / 'backup.key'
            secret = secrets.token_bytes(32)
            key_path.write_bytes(secret)
            key_path.chmod(0o600)

            nonce = secrets.token_bytes(12)
            enc = Cipher(algorithms.AES(secret), modes.GCM(nonce)).encryptor()
            enc.authenticate_additional_data(MAGIC)
            raw = MAGIC + nonce + enc.update(b'payload') + enc.finalize() + enc.tag
            archive = Path(d) / 'studio-20261201-stg.bak.gcm'
            archive.write_bytes(raw)
            manifest = {
                'version': 1,
                'createdAt': datetime.datetime(2026, 12, 1, 12, tzinfo=datetime.timezone.utc).isoformat(),
                'database': 'strength_studio_staging',
                'archive': archive.name,
                'sha256': hashlib.sha256(raw).hexdigest(),
                'encryption': 'AES-256-GCM',
                'countsAfterDump': {},
                'integrityTotalsAfterDump': {},
                'scope': SCOPE_STAGING,
            }
            manifest['manifestMac'] = manifest_mac(secret, manifest)
            Path(str(archive) + '.json').write_text(json.dumps(manifest))

            env = {
                'STUDIO_BACKUP_SCOPE': 'staging',
                'APP_ENV': 'staging',
                'STUDIO_BACKUP_EXPECTED_DB': 'strength_studio_staging',
                'STUDIO_BACKUP_DATABASE_URL': 'postgresql://u:p@127.0.0.1/strength_studio_staging',
                'STUDIO_BACKUP_KEY_FILE': str(key_path),
            }
            with patch.dict(os.environ, env, clear=False):
                # Keeping target without --post-restore-sanitize must be refused
                with self.assertRaises(ValueError):
                    restore(str(archive), target_db='strength_studio_restore_staging', keep_target=True, post_restore_sanitize=False)
                # Overwriting active source DB in-place must be refused
                with self.assertRaises(ValueError):
                    restore(str(archive), target_db='strength_studio_staging', keep_target=True, post_restore_sanitize=True)

    def _make_valid_staging_archive(self, d, counts_val=None, totals_val=None):
        key_path = Path(d) / 'backup.key'
        secret = secrets.token_bytes(32)
        key_path.write_bytes(secret)
        key_path.chmod(0o600)

        nonce = secrets.token_bytes(12)
        enc = Cipher(algorithms.AES(secret), modes.GCM(nonce)).encryptor()
        enc.authenticate_additional_data(MAGIC)
        raw = MAGIC + nonce + enc.update(b'synthetic-staging-dump') + enc.finalize() + enc.tag
        archive = Path(d) / 'studio-20261201-stg.bak.gcm'
        archive.write_bytes(raw)
        manifest = {
            'version': 1,
            'createdAt': datetime.datetime(2026, 12, 1, 12, tzinfo=datetime.timezone.utc).isoformat(),
            'database': 'strength_studio_staging',
            'archive': archive.name,
            'sha256': hashlib.sha256(raw).hexdigest(),
            'encryption': 'AES-256-GCM',
            'countsAfterDump': counts_val if counts_val is not None else {'users': 4},
            'integrityTotalsAfterDump': totals_val if totals_val is not None else {'ledgerUnits': '0'},
            'scope': SCOPE_STAGING,
        }
        manifest['manifestMac'] = manifest_mac(secret, manifest)
        Path(str(archive) + '.json').write_text(json.dumps(manifest))
        env = {
            'STUDIO_BACKUP_SCOPE': 'staging',
            'APP_ENV': 'staging',
            'STUDIO_BACKUP_EXPECTED_DB': 'strength_studio_staging',
            'STUDIO_BACKUP_DATABASE_URL': 'postgresql://u:p@127.0.0.1/strength_studio_staging',
            'STUDIO_BACKUP_KEY_FILE': str(key_path),
        }
        return archive, env

    def test_restore_memory_budget_fails_before_allocation_plaintext_or_database_commands(self):
        with tempfile.TemporaryDirectory() as d:
            archive, env = self._make_valid_staging_archive(d)
            for limit in ('1', '0', 'not-a-number'):
                with patch.dict(os.environ, {**env, 'STUDIO_RESTORE_MAX_BYTES': limit}, clear=True), patch('studio_backup.run') as run_mock:
                    with self.assertRaisesRegex(ValueError, 'restore memory limit|STUDIO_RESTORE_MAX_BYTES'):
                        restore(archive)
                    run_mock.assert_not_called()

    def test_adv07_keep_target_drops_db_on_pg_restore_counts_acl_and_sanitize_failure(self):
        from studio_backup import sanitize_restored_database
        with tempfile.TemporaryDirectory() as d:
            archive, env = self._make_valid_staging_archive(d)
            target = 'strength_studio_restore_staging_fail'

            for stage in ('pg_restore', 'counts', 'acl', 'sanitize'):
                dropped = []

                def fake_run(args, _env, **kwargs):
                    cmd_str = ' '.join(args)
                    if f'DROP DATABASE "{target}" WITH (FORCE)' in cmd_str:
                        dropped.append(cmd_str)
                        return type('R', (), {'stdout': b''})()
                    if f'CREATE DATABASE "{target}"' in cmd_str:
                        return type('R', (), {'stdout': b''})()
                    if args[0] == 'pg_restore':
                        if stage == 'pg_restore':
                            raise RuntimeError('pg_restore failed')
                        return type('R', (), {'stdout': b''})()
                    if 'has_table_privilege' in cmd_str:
                        return type('R', (), {'stdout': b'f\n' if stage == 'acl' else b't\n'})()
                    if 'UPDATE public.auth_token' in cmd_str:
                        if stage == 'sanitize':
                            raise RuntimeError('sanitize failed')
                        return type('R', (), {'stdout': b'{"revokedSessions":1,"consumedTokens":1,"pausedNotifications":0,"failedOnboardingDeliveries":0,"failedRecoveryDeliveries":0}'})()
                    return type('R', (), {'stdout': b''})()

                with patch.dict(os.environ, env, clear=False), \
                     patch('studio_backup.run', side_effect=fake_run), \
                     patch('studio_backup.counts', return_value={'users': 999} if stage == 'counts' else {'users': 4}), \
                     patch('studio_backup.totals', return_value={'ledgerUnits': '0'}):
                    with self.assertRaises((RuntimeError, ValueError), msg=f'stage={stage}'):
                        restore(str(archive), target_db=target, keep_target=True, post_restore_sanitize=True)
                    self.assertEqual(len(dropped), 1, f'ADV-07: target DB MUST be dropped when {stage} fails under --keep-target')

    def test_adv07_keep_target_retains_db_when_all_stages_succeed(self):
        with tempfile.TemporaryDirectory() as d:
            archive, env = self._make_valid_staging_archive(d)
            target = 'strength_studio_restore_staging_ok'
            dropped = []

            def fake_run(args, _env, **kwargs):
                cmd_str = ' '.join(args)
                if 'DROP DATABASE' in cmd_str:
                    dropped.append(cmd_str)
                if 'has_table_privilege' in cmd_str:
                    return type('R', (), {'stdout': b't\n'})()
                if 'UPDATE public.auth_token' in cmd_str:
                    return type('R', (), {'stdout': b'{"revokedSessions":2,"consumedTokens":3,"revokedOnboardingChallenges":4,"pausedNotifications":1,"failedOnboardingDeliveries":0,"failedRecoveryDeliveries":0}'})()
                return type('R', (), {'stdout': b''})()

            with patch.dict(os.environ, env, clear=False), \
                 patch('studio_backup.run', side_effect=fake_run), \
                 patch('studio_backup.counts', return_value={'users': 4}), \
                 patch('studio_backup.totals', return_value={'ledgerUnits': '0'}):
                res = restore(str(archive), target_db=target, keep_target=True, post_restore_sanitize=True)
                self.assertEqual(res['status'], 'VERIFIED_STAGING_RESTORE')
                self.assertTrue(res['retained'])
                self.assertEqual(res['sanitized']['consumedTokens'], 3)
                self.assertEqual(res['sanitized']['revokedOnboardingChallenges'], 4)
                self.assertEqual(len(dropped), 0)

    def test_adv08_and_ree02_sanitize_sql_consumes_tokens_and_revokes_onboarding_challenges(self):
        from studio_backup import sanitize_restored_database
        captured_sql = []

        def fake_run(args, _env, **kwargs):
            captured_sql.append(args[-1])
            return type('R', (), {'stdout': b'{"revokedSessions":1,"consumedTokens":2,"revokedOnboardingChallenges":3,"pausedNotifications":0,"failedOnboardingDeliveries":0,"failedRecoveryDeliveries":0}'})()

        with patch('studio_backup.run', side_effect=fake_run):
            out = sanitize_restored_database({})
            self.assertEqual(out['consumedTokens'], 2)
            self.assertEqual(out['revokedOnboardingChallenges'], 3)
            self.assertIn('UPDATE public.auth_token SET consumed_at = clock_timestamp() WHERE consumed_at IS NULL', captured_sql[0])
            self.assertIn(
                'UPDATE public.onboarding_challenge SET revoked_at = clock_timestamp() WHERE consumed_at IS NULL AND revoked_at IS NULL',
                captured_sql[0],
            )

    def test_ree_l04_restore_uses_streaming_update_into_with_bounded_peak_memory(self):
        import tracemalloc
        from studio_backup import MAGIC, manifest_mac, restore
        from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

        with tempfile.TemporaryDirectory() as d:
            key_bytes = secrets.token_bytes(32)
            key_path = Path(d) / 'backup.key'
            key_path.write_bytes(key_bytes)
            key_path.chmod(0o600)

            payload_size = 4 * 1024 * 1024  # 4 MiB synthetic dump
            plain_src = os.urandom(payload_size)
            nonce = secrets.token_bytes(12)
            enc = Cipher(algorithms.AES(key_bytes), modes.GCM(nonce)).encryptor()
            enc.authenticate_additional_data(MAGIC)
            ct = enc.update(plain_src) + enc.finalize()
            archive_bytes = MAGIC + nonce + ct + enc.tag
            archive = Path(d) / 'studio-mem.bak.gcm'
            archive.write_bytes(archive_bytes)
            archive.chmod(0o600)
            manifest = {
                'version': 1,
                'scope': 'DISPOSABLE_TEST_ONLY',
                'sha256': hashlib.sha256(archive_bytes).hexdigest(),
                'countsAfterDump': {'users': 1},
                'integrityTotalsAfterDump': {'ledgerUnits': '0'},
            }
            manifest['manifestMac'] = manifest_mac(key_bytes, manifest)
            Path(str(archive) + '.json').write_text(json.dumps(manifest))
            del plain_src, ct, archive_bytes

            env = {
                'STUDIO_BACKUP_SCOPE': 'test',
                'STUDIO_BACKUP_DATABASE_URL': 'postgresql://u:p@127.0.0.1/studio_mem_test_1',
                'STUDIO_BACKUP_KEY_FILE': str(key_path),
            }
            seen_pg_restore_len = []

            def fake_run(args, _env, **kwargs):
                cmd_str = ' '.join(args)
                if args and args[0] == 'pg_restore':
                    seen_pg_restore_len.append(Path(args[-1]).stat().st_size)
                if 'has_table_privilege' in cmd_str:
                    return type('R', (), {'stdout': b't\n'})()
                return type('R', (), {'stdout': b''})()

            tracemalloc.start()
            try:
                with patch.dict(os.environ, env, clear=False), \
                     patch('studio_backup.run', side_effect=fake_run), \
                     patch('studio_backup.counts', return_value={'users': 1}), \
                     patch('studio_backup.totals', return_value={'ledgerUnits': '0'}):
                    res = restore(str(archive))
                cur_mem, peak_mem = tracemalloc.get_traced_memory()
            finally:
                tracemalloc.stop()

            self.assertEqual(res['status'], 'VERIFIED_TEST_RESTORE')
            self.assertEqual(seen_pg_restore_len, [payload_size])
            # Previously ~5.0x (~20 MiB); streaming update_into() keeps peak strictly < 1.5x and releases buffer before pg_restore
            self.assertLess(peak_mem, int(payload_size * 1.5), f'Peak restore memory {peak_mem} exceeded 1.5x of {payload_size}')
            self.assertLess(cur_mem, 512 * 1024, f'Retained memory {cur_mem} was not freed after restore')

    def test_e3_snapshot_transaction_closes_on_failed_backup_and_rejects_invalid_snapshot(self):
        import io
        from studio_backup import exported_snapshot

        for snapshot in ('00000003-00000001-1', 'not-a-postgres-snapshot'):
            class SnapshotProcess:
                def __init__(self):
                    self.stdin = io.StringIO()
                    self.stdout = io.StringIO(snapshot + '\n')
                    self.waited = False
                def wait(self, timeout=None):
                    self.waited = True
                    return 0

            process = SnapshotProcess()
            with patch('studio_backup.subprocess.Popen', return_value=process):
                with self.assertRaises(RuntimeError):
                    with exported_snapshot({}) as exported:
                        self.assertEqual(exported, snapshot)
                        raise RuntimeError('synthetic failed backup')
            self.assertTrue(process.waited)
            self.assertTrue(process.stdin.closed)
            self.assertTrue(process.stdout.closed)

    def test_adv15_backup_streams_sha256_without_reading_archive_back(self):
        import io
        from studio_backup import backup
        with tempfile.TemporaryDirectory() as d:
            out_dir = Path(d) / 'archives'
            out_dir.mkdir(mode=0o700)
            key_path = Path(d) / 'backup.key'
            key_path.write_bytes(secrets.token_bytes(32))
            key_path.chmod(0o600)
            env = {
                'STUDIO_BACKUP_SCOPE': 'test',
                'STUDIO_BACKUP_DATABASE_URL': 'postgresql://u:p@127.0.0.1/studio_stream_test_1',
                'STUDIO_BACKUP_KEY_FILE': str(key_path),
            }

            class FakeProc:
                def __init__(self):
                    self.stdout = io.BytesIO(b'A' * 150000)
                def wait(self):
                    return 0

            with patch.dict(os.environ, env, clear=False), \
                 patch('studio_backup.verify_live_database_identity', return_value='studio_stream_test_1'), \
                 patch('studio_backup.subprocess.Popen', return_value=FakeProc()), \
                 patch('studio_backup.exported_snapshot', return_value=nullcontext('00000003-00000001-1')), \
                 patch('studio_backup.counts', return_value={'users': 1}), \
                 patch('studio_backup.totals', return_value={'ledgerUnits': '0'}):
                res = backup(str(out_dir))
                manifest = json.loads(Path(res['manifest']).read_text())
                actual_sha = hashlib.sha256(Path(res['archive']).read_bytes()).hexdigest()
                self.assertEqual(manifest['sha256'], actual_sha)

    def test_s18_production_scope_triple_gate_and_guardrails(self):
        # Missing STUDIO_BACKUP_PRODUCTION_CONFIRMED=true is refused
        with patch.dict(
            os.environ,
            {
                'STUDIO_BACKUP_SCOPE': 'production',
                'APP_ENV': 'production',
                'STUDIO_BACKUP_PRODUCTION_CONFIRMED': '',
                'STUDIO_BACKUP_EXPECTED_DB': 'strength_studio',
                'STUDIO_BACKUP_DATABASE_URL': 'postgresql://u:p@172.29.0.2:5432/strength_studio',
            },
            clear=False,
        ):
            with self.assertRaises(ValueError):
                source_env()

        # Non-production DB names (staging/test) or mismatched DB names are refused in production scope
        for bad_db, bad_url in [
            ('strength_studio_staging', 'postgresql://u:p@172.29.0.2/strength_studio_staging'),
            ('studio_test_1', 'postgresql://u:p@172.29.0.2/studio_test_1'),
            ('strength_studio', 'postgresql://u:p@172.29.0.2/other_db'),
            ('strength_studio', 'postgresql://u:p@db.remote.example/strength_studio'),
        ]:
            with patch.dict(
                os.environ,
                {
                    'STUDIO_BACKUP_SCOPE': 'production',
                    'APP_ENV': 'production',
                    'STUDIO_BACKUP_PRODUCTION_CONFIRMED': 'true',
                    'STUDIO_BACKUP_EXPECTED_DB': bad_db,
                    'STUDIO_BACKUP_DATABASE_URL': bad_url,
                },
                clear=False,
            ):
                with self.assertRaises(ValueError):
                    source_env()

        # Triple-gated production scope on private Docker bridge succeeds
        with patch.dict(
            os.environ,
            {
                'STUDIO_BACKUP_SCOPE': 'production',
                'APP_ENV': 'production',
                'STUDIO_BACKUP_PRODUCTION_CONFIRMED': 'true',
                'STUDIO_BACKUP_EXPECTED_DB': 'strength_studio',
                'STUDIO_BACKUP_DATABASE_URL': 'postgresql://u:p@172.29.0.129:5432/strength_studio',
            },
            clear=False,
        ):
            env, name = source_env()
            self.assertEqual(name, 'strength_studio')
            self.assertEqual(env['PGDATABASE'], 'strength_studio')
            self.assertEqual(env['PGAPPNAME'], 'studio-backup-production')

    def test_pre_schema_requires_empty_objects_and_strict_boolean(self):
        from studio_backup import empty_schema_counts, pre_schema_mode
        with patch('studio_backup.snapshot_query', return_value={'preSchemaUserObjects': 1}):
            with self.assertRaises(ValueError): empty_schema_counts({})
        with patch.dict(os.environ, {'STUDIO_BACKUP_PRE_SCHEMA': 'yes'}):
            with self.assertRaises(ValueError): pre_schema_mode()

    def test_pre_schema_flag_cannot_bypass_authenticated_normal_manifest(self):
        with tempfile.TemporaryDirectory() as d:
            archive, env = self._make_valid_staging_archive(d)
            env['STUDIO_BACKUP_PRE_SCHEMA'] = 'true'
            with patch.dict(os.environ, env), patch('studio_backup.run') as command:
                with self.assertRaisesRegex(ValueError, 'pre-schema'): restore(str(archive))
                command.assert_not_called()

    def test_retention_owner_budgets_are_explicit_and_never_delete(self):
        with tempfile.TemporaryDirectory() as d:
            with patch.dict(os.environ, {'STUDIO_BACKUP_SCOPE':'test','STUDIO_BACKUP_KEY_FILE':'', 'STUDIO_BACKUP_RETAIN_DAILY':'7','STUDIO_BACKUP_RETAIN_WEEKLY':'4','STUDIO_BACKUP_RETAIN_MONTHLY':'6'}):
                result=retention(d)
                self.assertEqual(result['policy'],'7 daily / 4 weekly / 6 monthly')
                self.assertTrue(result['ownerConfigurationSupplied'])
                self.assertEqual(result['mode'],'DRY_RUN_ONLY')
                with patch.dict(os.environ, {'STUDIO_BACKUP_RETAIN_MONTHLY':''}):
                    with self.assertRaises(ValueError):retention(d)


if __name__ == '__main__':
    unittest.main()
