import unittest
from ios_toolchain import check_ios_toolchain

class IosToolchainTests(unittest.TestCase):
    def test_current_sdk_floor_and_archive_provenance(self):
        self.assertTrue(check_ios_toolchain('Xcode 26.3\nBuild version 17C529\n','26.2','iphoneos26.2')['currentSdkFloorPassed'])
        for xcode,sdk,archive in [('Xcode 16.4\n','18.5','iphoneos18.5'),('Xcode 26.3\n','18.5','iphoneos18.5'),('Xcode 26.3\n','26.2','iphoneos26.1')]:
            with self.subTest(xcode=xcode,sdk=sdk,archive=archive),self.assertRaises(ValueError):check_ios_toolchain(xcode,sdk,archive)
