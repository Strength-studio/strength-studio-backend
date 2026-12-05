import unittest
from mobile_readiness import check_api_origin


class MobileReleaseOriginTests(unittest.TestCase):
    def test_explicit_real_https_origin_is_accepted(self):
        self.assertEqual(check_api_origin('https://studio.owner-domain.sa/api/v1/', distribution=True),
                         'https://studio.owner-domain.sa/api/v1/')

    def test_compile_placeholder_is_not_distributable(self):
        self.assertTrue(check_api_origin('https://studio.example.invalid/api/v1/'))
        with self.assertRaises(ValueError):
            check_api_origin('https://studio.example.invalid/api/v1/', distribution=True)

    def test_release_rejects_development_origins_and_credential_urls(self):
        for url in ['http://studio.owner-domain.sa/api/v1/', 'https://localhost/api/v1/',
                    'https://127.0.0.1/api/v1/', 'https://10.0.2.2/api/v1/',
                    'https://user:password@studio.owner-domain.sa/api/v1/',
                    'https://studio.owner-domain.sa/api/v1/?token=private',
                    'https://studio.owner-domain.sa/api/v1/#proof',
                    'https://studio.owner-domain.sa:3000/api/v1/',
                    'https://studio.owner-domain.sa/api/v1/../private/']:
            with self.subTest(url=url), self.assertRaises(ValueError):
                check_api_origin(url, distribution=True)


if __name__ == '__main__':
    unittest.main()
