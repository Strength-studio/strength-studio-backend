import json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from package_server_images import inspect_image, verify_bundle, file_hash, SCHEMA

class ServerBundleTests(unittest.TestCase):
    def test_source_user_schema_and_secret_contract(self):
        sha='a'*40
        cfg={'Config':{'User':'node','Labels':{'org.opencontainers.image.revision':sha,'io.strength-studio.schema':SCHEMA},'Env':[]},'Id':'sha256:test','Architecture':'amd64','Os':'linux'}
        with patch('package_server_images.subprocess.check_output',side_effect=lambda *a,**k:json.dumps([cfg])):
            self.assertEqual(inspect_image('backend',sha)['sourceSha'],sha)
            for field,value in [('User','0'),('Env',['AUTH_SIGNING_KEY=synthetic'])]:
                previous=cfg['Config'][field];cfg['Config'][field]=value
                with self.assertRaises(ValueError):inspect_image('backend',sha)
                cfg['Config'][field]=previous
            with self.assertRaises(ValueError):inspect_image('backend','b'*40)

    def test_manifest_hash_tamper_and_parent_escape(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d);archive=p/'server.tar.gz';archive.write_bytes(b'synthetic');manifest=p/'manifest.json'
            data={'version':1,'sourceSha':'a'*40,'archive':archive.name,'sha256':file_hash(archive)}
            manifest.write_text(json.dumps(data));self.assertTrue(verify_bundle(manifest)['verified'])
            archive.write_bytes(b'tampered')
            with self.assertRaises(ValueError):verify_bundle(manifest)
            data['archive']='../server.tar.gz';manifest.write_text(json.dumps(data))
            with self.assertRaises(ValueError):verify_bundle(manifest)
