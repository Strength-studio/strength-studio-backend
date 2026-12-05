#!/usr/bin/env python3
"""CI-only sequential scan of built release images; no registry push or runtime changes."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import urllib.request

VERSION='0.77.0'
SHA256='c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6'

def main():
    source=os.environ['GITHUB_SHA']
    output=Path(os.environ['RUNNER_TEMP'])/'studio-image-audit';output.mkdir(exist_ok=True)
    failed=False;summary=[]
    with tempfile.TemporaryDirectory(prefix='studio-trivy-') as directory:
        root=Path(directory);archive=root/'trivy.tar.gz'
        urllib.request.urlretrieve(f'https://github.com/aquasecurity/trivy/releases/download/v{VERSION}/trivy_{VERSION}_Linux-64bit.tar.gz',archive)
        if hashlib.sha256(archive.read_bytes()).hexdigest()!=SHA256:raise ValueError('Scanner checksum mismatch')
        with tarfile.open(archive)as bundle:
            member=bundle.getmember('trivy')
            if not member.isfile():raise ValueError('Invalid scanner archive')
            (root/'trivy').write_bytes(bundle.extractfile(member).read())
        (root/'trivy').chmod(0o700)
        for name in ('backend','dashboard','migrator','postgres','nginx'):
            path=output/f'{name}.json'
            subprocess.run([str(root/'trivy'),'image','--quiet','--image-src','docker','--scanners','vuln','--format','json','--output',str(path),f'strength-studio/{name}:{source}'],check=True)
            data=json.loads(path.read_text());vulns=[v for r in data.get('Results',[])for v in r.get('Vulnerabilities',[])if v['Severity']in ('HIGH','CRITICAL')]
            fixed=[v for v in vulns if v.get('FixedVersion')]
            summary.append({'image':name,'highCritical':len(vulns),'fixAvailable':len(fixed),'unfixed':len(vulns)-len(fixed)})
            failed=failed or bool(fixed)
    (output/'summary.json').write_text(json.dumps({'sourceSha':source,'scanner':VERSION,'images':summary,'gate':'FAIL'if failed else'PASS','scope':'fixed HIGH/CRITICAL; unfixed findings require release risk review'},indent=2)+'\n')
    print(json.dumps(summary))
    return 1 if failed else 0
if __name__=='__main__':raise SystemExit(main())
