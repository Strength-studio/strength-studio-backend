import datetime, hashlib, json, os, secrets, tempfile, unittest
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


if __name__ == '__main__':
    unittest.main()
