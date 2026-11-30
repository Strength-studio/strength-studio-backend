import datetime,json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from studio_backup import source_env,key,retention
class RehearsalPolicyTests(unittest.TestCase):
 def test_production_and_shared_names_are_refused(self):
  for url in ['postgresql://u:p@production.example/studio_restore_test_abc','postgresql://u:p@127.0.0.1/strength_studio','postgresql://u:p@127.0.0.1/production']:
   with patch.dict(os.environ,{'STUDIO_BACKUP_DATABASE_URL':url}):
    with self.assertRaises(ValueError):source_env()
 def test_keys_require_private_permissions_and_exact_bytes(self):
  with tempfile.TemporaryDirectory()as d:
   p=Path(d)/'key';p.write_bytes(b'x'*32);p.chmod(0o644)
   with patch.dict(os.environ,{'STUDIO_BACKUP_KEY_FILE':str(p)}):
    with self.assertRaises(ValueError):key()
    p.chmod(0o600);self.assertEqual(len(key()),32);p.write_bytes(b'short')
    with self.assertRaises(ValueError):key()
 def test_retention_keeps_recent_days_and_monthly_evidence_without_deleting_any_files(self):
  with tempfile.TemporaryDirectory()as d:
   today=datetime.datetime(2026,11,30,12,tzinfo=datetime.timezone.utc)
   for i in range(500):
    date=today-datetime.timedelta(days=i);name=f'studio-{date:%Y%m%d}-latest.bak.gcm';(Path(d)/(name+'.json')).write_text(json.dumps({'scope':'DISPOSABLE_TEST_ONLY','archive':name,'createdAt':date.isoformat()}))
   duplicate='studio-20261130-earlier.bak.gcm';(Path(d)/(duplicate+'.json')).write_text(json.dumps({'scope':'DISPOSABLE_TEST_ONLY','archive':duplicate,'createdAt':today.replace(hour=1).isoformat()}));before=set(Path(d).iterdir());result=retention(d);self.assertEqual(set(Path(d).iterdir()),before);self.assertEqual(result['mode'],'DRY_RUN_ONLY');self.assertIn(duplicate,result['wouldDelete'])
   for i in range(30):self.assertIn(f'studio-{today-datetime.timedelta(days=i):%Y%m%d}-latest.bak.gcm',result['retain'])
   for year,month in [(2026,m)for m in range(1,12)]+[(2025,12)]:self.assertTrue(any(n.startswith(f'studio-{year}{month:02d}')for n in result['retain']))
   self.assertTrue(all(not n.startswith('studio-202507')for n in result['retain']))
if __name__=='__main__':unittest.main()
