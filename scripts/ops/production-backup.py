#!/usr/bin/env python3
"""Run by the root-owned timer; no shell evaluation or credentials in arguments/logs."""
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import quote


def main():
    env = dict(os.environ)
    if env.get('STUDIO_BACKUP_PRODUCTION_CONFIRMED') != 'true':
        raise ValueError('Explicit production backup confirmation required')
    compose = ['docker', 'compose', '-f', 'compose.production.yml', '--env-file', '/etc/strength-studio/production.env']
    def docker(args):
        return subprocess.check_output(args, text=True, stderr=subprocess.DEVNULL).strip()
    cid = docker(compose + ['ps', '-q', 'postgres'])
    if not cid:
        raise ValueError('Database container unavailable')
    details = json.loads(docker(['docker', 'inspect', cid]))[0]
    addresses = [v['IPAddress'] for k, v in details['NetworkSettings']['Networks'].items() if k.endswith('_prod_internal')]
    if len(addresses) != 1 or not addresses[0]:
        raise ValueError('Expected isolated database network missing')
    database = env.get('PROD_POSTGRES_DB', 'strength_studio')
    if env.get('STUDIO_BACKUP_EXPECTED_DB') != database:
        raise ValueError('Backup target mismatch')
    password = env['POSTGRES_PASSWORD']
    env['APP_ENV'] = 'production'
    env['STUDIO_BACKUP_SCOPE'] = 'production'
    env['STUDIO_BACKUP_DATABASE_URL'] = f'postgresql://postgres:{quote(password, safe="")}@{addresses[0]}:5432/{quote(database, safe="")}'
    directory = Path(env.get('STUDIO_BACKUP_DIR', '/var/backups/strength-studio'))
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    directory.chmod(0o700)
    subprocess.run([sys.executable, 'infra/backup/studio_backup.py', 'backup', '--directory', str(directory)], env=env, check=True)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('Encrypted backup failed; inspect database availability, private credentials, key and storage.', file=sys.stderr)
        sys.exit(1)
