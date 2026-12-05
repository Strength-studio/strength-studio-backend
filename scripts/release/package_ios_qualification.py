"""Package only the explicitly unsigned CI archive; never export an IPA or provision devices."""
from pathlib import Path
import hashlib
import base64
import json
import plistlib
import subprocess
from ios_toolchain import check_ios_toolchain

root = Path(__file__).resolve().parents[2]
mobile = root / 'apps/mobile'
archives = list((mobile / 'build/ios/archive').glob('*.xcarchive'))
if len(archives) != 1:
    raise SystemExit('Expected exactly one no-codesign qualification archive')
archive = archives[0]
config = (mobile / 'ios/Flutter/Generated.xcconfig').read_text()
lines = [line.partition('=')[2] for line in config.splitlines() if line.startswith('DART_DEFINES=')]
defines = [base64.b64decode(value).decode('utf8') for line in lines for value in line.split(',') if value]
origins = [v.partition('=')[2] for v in defines if v.startswith('API_BASE_URL=')]
if origins != ['https://studio.example.invalid/api/v1/']:
    raise SystemExit('Qualification archive must use the explicit nonproduction CI API origin')
apps = list((archive / 'Products/Applications').glob('*.app'))
if len(apps) != 1 or (apps[0] / 'embedded.mobileprovision').exists():
    raise SystemExit('Qualification must not contain a provisioning profile')
if subprocess.run(['codesign', '--display', str(apps[0])], capture_output=True).returncode == 0:
    raise SystemExit('Qualification archive unexpectedly contains a signed main application')
if list((mobile / 'build/ios/ipa').glob('*.ipa')):
    raise SystemExit('No IPA is permitted in the unsigned qualification job')
output = mobile / 'build/ios/strength-studio-unsigned.xcarchive.tar.gz'
subprocess.run(['tar', '-czf', str(output), '-C', str(archive.parent), archive.name], check=True)
sha = hashlib.sha256()
with output.open('rb') as f:
    for chunk in iter(lambda: f.read(1024 * 1024), b''):
        sha.update(chunk)
info = plistlib.loads((apps[0] / 'Info.plist').read_bytes())
toolchain = check_ios_toolchain(subprocess.check_output(['xcodebuild', '-version'], text=True),
                                subprocess.check_output(['xcrun', '--sdk', 'iphoneos', '--show-sdk-version'], text=True).strip(),
                                info.get('DTSDKName', ''))
metadata = {
    'toolchain': toolchain,
    'minimumOSVersion': info.get('MinimumOSVersion'),
    'sourceSha': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip(),
    'artifact': output.name,
    'sha256': sha.hexdigest(),
    'bundleId': info['CFBundleIdentifier'],
    'version': info['CFBundleShortVersionString'],
    'buildNumber': info['CFBundleVersion'],
    'pubspecLockSha256': hashlib.sha256((mobile / 'pubspec.lock').read_bytes()).hexdigest(),
    'apiOrigin': origins[0],
    'signing': 'DISABLED',
    'ipaGenerated': False,
    'distributionReady': False,
    'physicalDevices': 'NOT_TESTED',
    'providerDelivery': 'NOT_TESTED',
}
(mobile / 'build/ios/qualification-manifest.json').write_text(json.dumps(metadata, indent=2) + '\n')
print(json.dumps(metadata))
