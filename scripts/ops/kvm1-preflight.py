#!/usr/bin/env python3
"""Read-only release/env gate. Never sources a shell file or contacts a server/provider."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import stat
import subprocess
from urllib.parse import urlsplit

SECRET_KEYS = ('POSTGRES_PASSWORD', 'STUDIO_API_PASSWORD', 'AUTH_SIGNING_KEY',
               'ONBOARDING_DELIVERY_KEY', 'DASHBOARD_CSRF_KEY', 'SMTP_USER', 'SMTP_PASS')

def read_environment(path):
    path = Path(path)
    info = path.lstat()
    if path.is_symlink() or not stat.S_ISREG(info.st_mode) or info.st_mode & 0o077 or info.st_uid != os.getuid():
        raise ValueError('Environment file must be a private regular file owned by the current operator')
    result = {}
    for line in path.read_text().splitlines():
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        key, separator, value = line.partition('=')
        if not separator or not re.fullmatch(r'[A-Z][A-Z0-9_]*', key) or key in result:
            raise ValueError('Unsupported or duplicate environment assignment')
        value = value.strip()
        single_quoted = value.startswith("'") and value.endswith("'")
        if value[:1] in ("'", '"'):
            if len(value) < 2 or value[-1] != value[0]:
                raise ValueError('Unbalanced environment quoting')
            value = value[1:-1]
        if '$' in value and not single_quoted:
            raise ValueError('Literal dollar values require single quotes for Compose compatibility')
        result[key] = value
    return result

def public_hostname(value):
    name = value.lower()
    return bool(re.fullmatch(r'(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}', name)) and not any(
        name == suffix or name.endswith('.' + suffix)
        for suffix in ('example.com', 'example.net', 'example.org', 'example', 'invalid', 'test', 'localhost', 'local', 'internal', 'lan'))

def validate(env, source_sha, authorized=False, now=None):
    errors = []
    def require(condition, message):
        if not condition:
            errors.append(message)
    require(bool(re.fullmatch(r'[0-9a-f]{40}', env.get('STUDIO_RELEASE_ID', ''))) and env.get('STUDIO_RELEASE_ID') == source_sha,
            'STUDIO_RELEASE_ID must equal the checked-out immutable commit')
    host = env.get('PROD_SERVER_NAME', '')
    require(public_hostname(host), 'PROD_SERVER_NAME requires the final public studio hostname')
    origin = urlsplit(env.get('DASHBOARD_ORIGIN', ''))
    require(origin.scheme == 'https' and origin.netloc == host and not origin.path and not origin.query and not origin.fragment,
            'DASHBOARD_ORIGIN must be the exact HTTPS studio origin')
    for key in SECRET_KEYS:
        value = env.get(key, '')
        require(bool(value) and not re.search(r'REPLACE|PLACEHOLDER|example|changeme', value, re.I), key + ' is missing or a placeholder')
    for key in ('POSTGRES_PASSWORD', 'STUDIO_API_PASSWORD'):
        require(bool(re.fullmatch(r'[0-9a-fA-F]{48,128}', env.get(key, ''))), key + ' must use generated URL-safe hex for Compose database URLs')
    require(env.get('POSTGRES_PASSWORD') != env.get('STUDIO_API_PASSWORD'), 'Database owner and runtime passwords must differ')
    keys = [env.get(k, '') for k in ('AUTH_SIGNING_KEY', 'ONBOARDING_DELIVERY_KEY', 'DASHBOARD_CSRF_KEY')]
    require(all(re.fullmatch(r'[0-9a-fA-F]{64}', k) for k in keys) and len(set(keys)) == 3,
            'Cryptographic keys require three distinct 32-byte hex values')
    require(public_hostname(env.get('SMTP_HOST', '')), 'SMTP_HOST requires the configured non-placeholder provider hostname')
    require(env.get('EMAIL_TRANSPORT') == 'smtp', 'EMAIL_TRANSPORT must be smtp')
    require(bool(re.fullmatch(r'[0-9]{1,5}', env.get('SMTP_PORT', ''))) and 1 <= int(env.get('SMTP_PORT', '0')) <= 65535 and env.get('SMTP_SECURE') in ('true','false'),
            'SMTP port and implicit-TLS/mandatory-STARTTLS mode must match the chosen provider')
    sender = re.fullmatch(r'(?:[^<>\r\n]+<[^@\s<>]+@([^@\s<>]+)>|[^@\s<>]+@([^@\s<>]+))', env.get('EMAIL_FROM', ''))
    require(bool(sender) and public_hostname(next((v for v in sender.groups() if v), '') if sender else ''),
            'EMAIL_FROM must identify the configured studio-owned sending domain')
    require(env.get('PUSH_TRANSPORT', 'disabled') == 'disabled', 'Push provider is intentionally unselected; transport must remain disabled')
    proxy_ips = [env.get('PROD_NGINX_IP', '172.29.0.10'), env.get('PROD_DASHBOARD_IP', '172.29.0.20')]
    require(len(set(proxy_ips)) == 2 and all(re.fullmatch(r'172\.29\.0\.(?:[1-9]|[1-9][0-9]|1[01][0-9]|12[0-6])', p) for p in proxy_ips),
            'Proxy addresses must be distinct static addresses outside the dynamic Docker range')
    require(env.get('TRUSTED_PROXIES') == ','.join(p + '/32' for p in proxy_ips), 'TRUSTED_PROXIES must match exactly the two configured proxy /32 addresses')
    require(env.get('STUDIO_BACKUP_SCOPE') == 'production' and env.get('STUDIO_BACKUP_EXPECTED_DB') == env.get('PROD_POSTGRES_DB'),
            'Backup scope and exact database confirmation must match production')
    if authorized:
        require(env.get('STUDIO_BACKUP_PRODUCTION_CONFIRMED') == 'true', 'Explicit production backup commissioning confirmation is required')
        require(env.get('PRODUCTION_DEPLOYMENT_AUTHORIZED') == 'true', 'Explicit owner deployment authorization attestation is required')
        try:
            verified = datetime.fromisoformat(env.get('PRODUCTION_BACKUP_VERIFIED_AT', '').replace('Z', '+00:00'))
            require(verified.tzinfo is not None and verified <= (now or datetime.now(timezone.utc)), 'Restore verification timestamp cannot be naive or in the future')
        except (ValueError, TypeError):
            errors.append('PRODUCTION_BACKUP_VERIFIED_AT requires the actual approved restore rehearsal timestamp')
        key_path = Path(env.get('STUDIO_BACKUP_KEY_FILE', '/nonexistent'))
        try:
            info = key_path.lstat()
            require(not key_path.is_symlink() and stat.S_ISREG(info.st_mode) and not info.st_mode & 0o077 and info.st_uid == os.getuid() and info.st_size == 32,
                    'Backup key requires a private owner-controlled regular32-byte file')
        except OSError:
            errors.append('Private backup key file is unavailable')
    return errors

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file', required=True)
    parser.add_argument('--require-authorized', action='store_true')
    args = parser.parse_args()
    try:
        env = read_environment(args.env_file)
        source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True, stderr=subprocess.DEVNULL).strip()
        errors = validate(env, source, args.require_authorized)
        if args.require_authorized and subprocess.check_output(['git', 'status', '--porcelain'], text=True).strip():
            errors.append('Release checkout contains uncommitted or untracked files')
        print(json.dumps({'status': 'BLOCKED' if errors else 'PASS_WITH_EXTERNAL_DEPENDENCIES',
                          'sourceSha': source, 'checks': errors,
                          'liveHostVerified': False, 'providerDeliveryVerified': False,
                          'businessConfigurationVerified': False, 'pushOperational': False}))
        return 1 if errors else 0
    except Exception:
        # Never expose parse failures, file values, subprocess output or credentials.
        print(json.dumps({'status': 'BLOCKED', 'checks': ['Private environment or release checkout could not be validated']}))
        return 1

if __name__ == '__main__':
    raise SystemExit(main())
