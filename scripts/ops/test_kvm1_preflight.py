import importlib.util
from datetime import datetime, timezone
import os
from pathlib import Path
import secrets
import tempfile
import unittest

spec=importlib.util.spec_from_file_location('preflight',Path(__file__).with_name('kvm1-preflight.py'))
preflight=importlib.util.module_from_spec(spec);spec.loader.exec_module(preflight)
class PreflightTests(unittest.TestCase):
 def environment(self):
  return {'STUDIO_RELEASE_ID':'a'*40,'PROD_SERVER_NAME':'studio.acceptance-fixture.org','DASHBOARD_ORIGIN':'https://studio.acceptance-fixture.org','POSTGRES_PASSWORD':secrets.token_hex(24),'STUDIO_API_PASSWORD':secrets.token_hex(24),'AUTH_SIGNING_KEY':secrets.token_hex(32),'ONBOARDING_DELIVERY_KEY':secrets.token_hex(32),'DASHBOARD_CSRF_KEY':secrets.token_hex(32),'SMTP_HOST':'mail.acceptance-fixture.org','SMTP_USER':'synthetic-smtp-user','SMTP_PASS':'synthetic-private-passphrase','SMTP_PORT':'587','SMTP_SECURE':'false','EMAIL_TRANSPORT':'smtp','EMAIL_FROM':'Strength Studio <no-reply@sender-fixture.org>','PUSH_TRANSPORT':'disabled','TRUSTED_PROXIES':'172.29.0.10/32,172.29.0.20/32','STUDIO_BACKUP_SCOPE':'production','STUDIO_BACKUP_EXPECTED_DB':'strength_studio','PROD_POSTGRES_DB':'strength_studio'}
 def test_configured_inspection_does_not_claim_or_require_live_authorization(self):
  env=self.environment();self.assertEqual(preflight.validate(env,'a'*40),[])
  self.assertTrue(preflight.validate(env,'a'*40,True))
 def test_authorized_start_requires_actual_rehearsal_key_custody_and_matching_release(self):
  with tempfile.TemporaryDirectory()as directory:
   key=Path(directory)/'key';key.write_bytes(secrets.token_bytes(32));key.chmod(0o600)
   env={**self.environment(),'PRODUCTION_DEPLOYMENT_AUTHORIZED':'true','STUDIO_BACKUP_PRODUCTION_CONFIRMED':'true','PRODUCTION_BACKUP_VERIFIED_AT':'2026-12-04T00:00:00Z','STUDIO_BACKUP_KEY_FILE':str(key)}
   self.assertEqual(preflight.validate(env,'a'*40,True,datetime(2026,12,5,tzinfo=timezone.utc)),[])
   self.assertTrue(preflight.validate({**env,'PRODUCTION_BACKUP_VERIFIED_AT':'2099-01-01T00:00:00Z'},'a'*40,True))
   key.chmod(0o644);self.assertTrue(preflight.validate(env,'a'*40,True))
   self.assertTrue(preflight.validate(env,'b'*40,True))
 def test_placeholder_origin_proxy_and_key_failures_do_not_echo_secrets(self):
  env=self.environment()
  for changes in [{'PROD_SERVER_NAME':'studio.example.com'},{'DASHBOARD_ORIGIN':'http://studio.acceptance-fixture.org'},{'TRUSTED_PROXIES':'0.0.0.0/0'},{'AUTH_SIGNING_KEY':env['ONBOARDING_DELIVERY_KEY']},{'SMTP_PASS':'REPLACE_WITH_SECRET'},{'PUSH_TRANSPORT':'unselected-provider'}]:
   errors=preflight.validate({**env,**changes},'a'*40);self.assertTrue(errors)
   self.assertNotIn(env['POSTGRES_PASSWORD'],str(errors));self.assertNotIn(env['SMTP_PASS'],str(errors))
 def test_private_env_parsing_never_sources_shell_or_interpolates_values(self):
  with tempfile.TemporaryDirectory()as directory:
   path=Path(directory)/'env';path.write_text("SMTP_PASS='literal$(touch /should-never-run)'\nEMAIL_FROM=Studio <no-reply@sender-fixture.org>\n");path.chmod(0o600)
   self.assertEqual(preflight.read_environment(path)['SMTP_PASS'],'literal$(touch /should-never-run)')
   path.write_text('A=one\nA=two\n');self.assertRaises(ValueError,preflight.read_environment,path)
   path.chmod(0o644);self.assertRaises(ValueError,preflight.read_environment,path)
   link=Path(directory)/'link';link.symlink_to(path);self.assertRaises(ValueError,preflight.read_environment,link)
if __name__=='__main__':unittest.main()
