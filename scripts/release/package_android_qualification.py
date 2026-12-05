#!/usr/bin/env python3
"""Qualify CI debug/unsigned Android artifacts; never signs or uploads to Play."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import zipfile

ROOT=Path(__file__).resolve().parents[2]
API_ORIGIN='https://studio.example.invalid/api/v1/'

def check_elf(data):
    if data[:4]!=b'\x7fELF':raise ValueError('Invalid native library')
    if data[4]!=2:return False # 16 KiB acceptance concerns arm64/x86_64; report 32-bit separately.
    if data[5]!=1 or len(data)<64:raise ValueError('Unexpected ELF encoding')
    start=struct.unpack_from('<Q',data,32)[0];size,count=struct.unpack_from('<HH',data,54)
    if size<56 or start+size*count>len(data):raise ValueError('Invalid ELF program headers')
    loads=0
    for i in range(count):
        off=start+i*size
        if struct.unpack_from('<I',data,off)[0]!=1:continue
        loads+=1
        position,address=struct.unpack_from('<QQ',data,off+8);alignment=struct.unpack_from('<Q',data,off+48)[0]
        if alignment<16384 or (address-position)%16384:raise ValueError('64-bit LOAD segment is not 16 KiB aligned')
    if not loads:raise ValueError('Native library has no loadable segments')
    return True

def inspect_zip(path, *, unsigned):
    checked=[]
    with zipfile.ZipFile(path)as archive:
        if archive.testzip():raise ValueError('Corrupt Android artifact')
        for name in archive.namelist():
            if unsigned and re.fullmatch(r'META-INF/[^/]+\.(RSA|DSA|EC)',name,re.I):raise ValueError('Unsigned qualification unexpectedly contains a signing certificate')
            if name.endswith('.so')and check_elf(archive.read(name)):checked.append(name)
    if not checked:raise ValueError('No 64-bit native libraries were qualified')
    return checked

def sha256(path):
    h=hashlib.sha256()
    with Path(path).open('rb')as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()

def main():
    mobile=ROOT/'apps/mobile';sdk=Path(os.environ.get('ANDROID_HOME')or os.environ['ANDROID_SDK_ROOT'])
    versions=sorted((sdk/'build-tools').iterdir(),key=lambda p:tuple(int(v)for v in re.findall(r'\d+',p.name)),reverse=True)
    tools=next((p for p in versions if (p/'zipalign').exists()and(p/'aapt').exists()and(p/'apksigner').exists()),None)
    if tools is None:raise ValueError('Android build verification tools unavailable')
    # This packager is deliberately limited to CI's public nonproduction origin.
    if os.environ.get('STUDIO_QUALIFICATION_API_ORIGIN')!=API_ORIGIN:raise ValueError('Qualification API origin must be explicit')
    artifacts=[('debug-apk',mobile/'build/app/outputs/flutter-apk/app-debug.apk',False),('unsigned-release-apk',mobile/'build/app/outputs/flutter-apk/app-release.apk',True),('unsigned-release-aab',mobile/'build/app/outputs/bundle/release/app-release.aab',True)]
    output=mobile/'build/android-qualification';output.mkdir(exist_ok=False);results=[]
    for kind,path,unsigned in artifacts:
        libraries=inspect_zip(path,unsigned=unsigned)
        if path.suffix=='.apk':
            subprocess.run([str(tools/'zipalign'),'-c','-P','16','4',str(path)],check=True,capture_output=True)
            signed=subprocess.run([str(tools/'apksigner'),'verify',str(path)],capture_output=True).returncode==0
            if signed==unsigned:raise ValueError('Unexpected Android qualification signing state')
            badging=subprocess.check_output([str(tools/'aapt'),'dump','badging',str(path)],text=True)
            if "package: name='com.strengthstudio.strength_studio'"not in badging or "targetSdkVersion:'36'"not in badging or "sdkVersion:'24'"not in badging:raise ValueError('Android ID/minimum/target SDK differs from reviewed configuration')
        target=output/path.name;shutil.copyfile(path,target)
        results.append({'kind':kind,'file':target.name,'sha256':sha256(target),'bytes':target.stat().st_size,'unsigned':unsigned,'elf64Aligned16KiB':libraries})
    metadata={'sourceSha':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),'applicationId':'com.strengthstudio.strength_studio','applicationIdFinal':False,'apiOrigin':API_ORIGIN,'targetSdk':36,'minSdk':24,'pubspecLockSha256':sha256(mobile/'pubspec.lock'),'artifacts':results,'distributionReady':False,'physicalDevices':'NOT_TESTED','runtime16KiB':'NOT_TESTED','providerDelivery':'NOT_TESTED','playUploadPerformed':False}
    (output/'qualification-manifest.json').write_text(json.dumps(metadata,indent=2)+'\n');print(json.dumps(metadata))
if __name__=='__main__':main()
