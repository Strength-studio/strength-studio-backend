"""Offline repository checks. Never signs, connects to providers, or approves distribution."""
import argparse
import ipaddress
import json
from pathlib import Path
import plistlib
import struct
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET


def check_api_origin(value, *, distribution=False):
    u = urlsplit(value)
    if (u.scheme != 'https' or not u.hostname or u.username or u.password
            or u.query or u.fragment or u.path != '/api/v1/' or u.port not in (None, 443)):
        raise ValueError('Explicit HTTPS API origin ending /api/v1/ is required')
    host = u.hostname.lower()
    if host == 'localhost' or host.endswith('.localhost'):
        raise ValueError('A release API cannot use localhost')
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address and not address.is_global:
        raise ValueError('A release API cannot use a private or loopback IP')
    if distribution and (host.endswith(('.invalid', '.test', '.example'))
                         or host in ('example.com', 'example.org', 'example.net')
                         or host.endswith(('.example.com', '.example.org', '.example.net'))):
        raise ValueError('An approved real API origin is required for distribution')
    return value


def inspect_repository(root):
    mobile = Path(root) / 'apps/mobile'
    info = plistlib.loads((mobile / 'ios/Runner/Info.plist').read_bytes())
    privacy = plistlib.loads((mobile / 'ios/Runner/PrivacyInfo.xcprivacy').read_bytes())
    if not {'en', 'ar'}.issubset(set(info.get('CFBundleLocalizations', []))):
        raise ValueError('iOS English/Arabic localizations are missing')
    if info.get('NSAppTransportSecurity', {}).get('NSAllowsArbitraryLoads'):
        raise ValueError('iOS arbitrary transport loads must not be enabled')
    if privacy.get('NSPrivacyTracking') or privacy.get('NSPrivacyTrackingDomains'):
        raise ValueError('No tracking integration is approved')
    entries = privacy.get('NSPrivacyCollectedDataTypes', [])
    actual = {v['NSPrivacyCollectedDataType'] for v in entries}
    required = {'NSPrivacyCollectedDataType' + v for v in
                ['Name', 'EmailAddress', 'UserID', 'PurchaseHistory', 'OtherFinancialInfo',
                 'PhotosorVideos', 'OtherUserContent', 'ProductInteraction', 'Fitness']}
    if not required.issubset(actual):
        raise ValueError('Manifest must describe the actual account, financial and evidence data')
    for v in entries:
        if v.get('NSPrivacyCollectedDataTypeTracking') or not v.get('NSPrivacyCollectedDataTypePurposes'):
            raise ValueError('Unexpected tracking or missing data purpose')
    app_icons = mobile / 'ios/Runner/Assets.xcassets/AppIcon.appiconset'
    index = json.loads((app_icons / 'Contents.json').read_text())
    marketing = [v for v in index['images'] if v.get('idiom') == 'ios-marketing']
    if len(marketing) != 1:
        raise ValueError('Exactly one store marketing icon is required')
    for v in marketing:
        if v.get('idiom') != 'ios-marketing':
            continue
        raw = (app_icons / v['filename']).read_bytes()
        if raw[:8] != bytes.fromhex('89504e470d0a1a0a'):
            raise ValueError('Store icon must be PNG')
        width, height, bits, color, _, _, _ = struct.unpack('>IIBBBBB', raw[16:29])
        if (width, height) != (1024, 1024) or color != 2:
            raise ValueError('Store icon must be1024x1024 without an alpha channel')
    manifest = ET.parse(mobile / 'android/app/src/main/AndroidManifest.xml').getroot()
    android = '{http://schemas.android.com/apk/res/android}'
    application = manifest.find('application')
    if application.get(android + 'usesCleartextTraffic') != 'false':
        raise ValueError('Android release cleartext traffic must be disabled')
    if application.get(android + 'allowBackup') != 'false':
        raise ValueError('Android secure credential backup must be disabled')
    return {
        'status': 'PASS_WITH_EXTERNAL_DEPENDENCIES',
        'checks': ['EN_AR', 'ATS', 'PRIVACY_DATA_MAP', 'NON_TRACKING', 'STORE_ICON',
                   'ANDROID_CLEAR_TEXT_DISABLED', 'ANDROID_BACKUP_DISABLED'],
        'distributionReady': False,
        'push': 'BLOCKED_PROVIDER_UNSELECTED',
        'signing': 'NOT_TESTED',
        'physicalDevices': 'NOT_TESTED',
        'liveProviderDelivery': 'NOT_TESTED',
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--repository', default='.')
    p.add_argument('--api-base-url')
    p.add_argument('--distribution', action='store_true')
    a = p.parse_args()
    try:
        result = inspect_repository(a.repository)
        if a.api_base_url:
            check_api_origin(a.api_base_url, distribution=a.distribution)
        if a.distribution:
            raise ValueError('Distribution is blocked: studio push provider, signing and physical acceptance remain pending')
        print(json.dumps(result))
    except (ValueError, OSError, KeyError) as e:
        print(json.dumps({'status': 'BLOCKED', 'reason': str(e), 'distributionReady': False}))
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
