"""Current unsigned iOS qualification floor; never an upload/signing approval."""
import re

def check_ios_toolchain(xcode, sdk, archive_sdk):
    match=re.match(r'Xcode (\d+)(?:\.\d+)*\n',xcode)
    if not match or int(match.group(1))<26 or not re.fullmatch(r'\d+\.\d+(?:\.\d+)?',sdk) or int(sdk.split('.')[0])<26:
        raise ValueError('Current upload SDK floor requires Xcode 26 and iOS SDK 26 or later')
    if archive_sdk!='iphoneos'+sdk:
        raise ValueError('Archive SDK does not match the qualified selected toolchain')
    return {'xcode':xcode.strip(),'iosSdk':sdk,'archiveSdk':archive_sdk,'currentSdkFloorPassed':True}
