#!/usr/bin/env python3
"""Package already-built immutable-source images. Never deploys, runs a container, or pushes a registry."""
import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT=Path(__file__).resolve().parents[2]
IMAGE_NAMES=('backend','dashboard','migrator','postgres','nginx')
SCHEMA=re.search(r"EXPECTED_MIGRATION = '([^']+)'",(ROOT/'apps/backend/src/platform/schema-version.ts').read_text()).group(1)

def file_hash(path):
    h=hashlib.sha256()
    with Path(path).open('rb')as stream:
        for chunk in iter(lambda:stream.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()

def inspect_image(name,source):
    ref=f'strength-studio/{name}:{source}'
    result=json.loads(subprocess.check_output(['docker','image','inspect',ref],stderr=subprocess.DEVNULL))[0]
    config=result['Config'];labels=config.get('Labels')or{}
    if labels.get('org.opencontainers.image.revision')!=source or (name in ('backend','dashboard','migrator') and config.get('User')not in ('node','1000','1000:1000')):
        raise ValueError('Image source/user does not match the release contract')
    if name=='backend'and labels.get('io.strength-studio.schema')!=SCHEMA:
        raise ValueError('Backend image schema marker does not match the executable')
    if any(v.partition('=')[0]in {'AUTH_SIGNING_KEY','ONBOARDING_DELIVERY_KEY','DASHBOARD_CSRF_KEY','POSTGRES_PASSWORD','STUDIO_API_PASSWORD','SMTP_PASS'}for v in config.get('Env',[])):
        raise ValueError('A runtime secret was baked into an image')
    return {'reference':ref,'imageId':result['Id'],'architecture':result['Architecture'],'os':result['Os'],'user':config.get('User',''),'sourceSha':source}

def verify_bundle(path):
    path=Path(path);data=json.loads(path.read_text());name=data.get('archive','')
    if data.get('version')!=1 or not re.fullmatch(r'[0-9a-f]{40}',data.get('sourceSha','')) or Path(name).name!=name or not name.endswith('.tar.gz'):
        raise ValueError('Invalid release manifest')
    archive=path.parent/name
    if archive.is_symlink()or not archive.is_file()or file_hash(archive)!=data.get('sha256'):
        raise ValueError('Server image archive integrity mismatch')
    return {'verified':True,'sourceSha':data['sourceSha'],'distributionReady':False,'deploymentPerformed':False}

def package(output):
    source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    if not re.fullmatch(r'[0-9a-f]{40}',source)or subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():
        raise ValueError('A clean immutable checkout is required')
    images=[inspect_image(name,source)for name in IMAGE_NAMES]
    output=Path(output);output.mkdir(mode=0o700)
    archive=output/f'strength-studio-server-{source}.tar.gz'
    temporary=archive.with_suffix('.partial')
    try:
        with temporary.open('xb')as stream:
            temporary.chmod(0o600)
            with gzip.GzipFile(fileobj=stream,mode='wb',mtime=0)as compressed:
                with subprocess.Popen(['docker','image','save',*[i['reference']for i in images]],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)as process:
                    for chunk in iter(lambda:process.stdout.read(1024*1024),b''):compressed.write(chunk)
                    if process.wait()!=0:raise ValueError('Docker image export failed')
        temporary.rename(archive)
        manifest={'version':1,'sourceSha':source,'schemaMigration':SCHEMA,'createdAt':datetime.now(timezone.utc).isoformat(),'archive':archive.name,'sha256':file_hash(archive),'images':images,'includesProductionConfiguration':False,'signed':False,'deploymentPerformed':False}
        path=output/'server-images.manifest.json';path.write_text(json.dumps(manifest,indent=2)+'\n');path.chmod(0o600)
        return verify_bundle(path)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise

def main():
    parser=argparse.ArgumentParser(description=__doc__);group=parser.add_mutually_exclusive_group(required=True);group.add_argument('--output');group.add_argument('--verify');args=parser.parse_args()
    try:print(json.dumps(package(args.output)if args.output else verify_bundle(args.verify)))
    except Exception:print(json.dumps({'status':'BLOCKED','reason':'Release image contract or archive verification failed','deploymentPerformed':False}));return 1
    return 0
if __name__=='__main__':raise SystemExit(main())
