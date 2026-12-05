import struct, tempfile, unittest, zipfile
from pathlib import Path
from package_android_qualification import check_elf, inspect_zip

def elf(alignment=16384):
    b=bytearray(120);b[:6]=b'\x7fELF\x02\x01';struct.pack_into('<Q',b,32,64);struct.pack_into('<HH',b,54,56,1);struct.pack_into('<I',b,64,1);struct.pack_into('<Q',b,112,alignment);return bytes(b)

class AndroidArtifactTests(unittest.TestCase):
    def test_elf_rejects_4k_invalid_and_truncated_loads(self):
        self.assertTrue(check_elf(elf()))
        for b in (elf(4096),elf()[:70],b'bad'):
            with self.assertRaises((ValueError,IndexError)):check_elf(b)

    def test_unsigned_archive_rejects_certificate_and_requires_native_libraries(self):
        with tempfile.TemporaryDirectory()as d:
            p=Path(d)/'test.aab'
            with zipfile.ZipFile(p,'w')as z:z.writestr('base/lib/arm64-v8a/libapp.so',elf())
            self.assertEqual(len(inspect_zip(p,unsigned=True)),1)
            with zipfile.ZipFile(p,'a')as z:z.writestr('META-INF/OWNER.RSA',b'synthetic')
            with self.assertRaises(ValueError):inspect_zip(p,unsigned=True)
