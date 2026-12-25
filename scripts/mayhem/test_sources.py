"""Offline contract tests. No live service is contacted by this suite."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from sources import PublicCache, current_kit


class PublicSources(unittest.TestCase):
    def test_offline_uses_one_open_and_never_calls_the_website_for_a_missing_record(self):
        with tempfile.TemporaryDirectory() as folder:
            cache = PublicCache(Path(folder))
            with patch('sources.request_json') as request, patch.object(Path, 'exists', side_effect=AssertionError('extra network round trip')):
                with self.assertRaisesRegex(ValueError, 'missing cached snapshot'):
                    cache.get('https://data.aramkit.cn/data/versions.json')
                request.assert_not_called()

    def test_same_version_cached_after_digest_check(self):
        raw = b'{"championId":22}'
        expected = hashlib.sha256(raw).hexdigest()
        with tempfile.TemporaryDirectory() as folder:
            cache = PublicCache(Path(folder), offline=False)
            address = 'https://raw.githubusercontent.com/pearljamx/league-assistant-cn/aramgg-data/champions/22.json'
            with patch('sources.request_json', return_value=raw) as request:
                data = cache.get(address, expected)
                self.assertEqual(json.loads(data)['championId'], 22)
                self.assertEqual(cache.get(address, expected), raw)
                self.assertEqual(request.call_count, 1)
            with self.assertRaises(ValueError):
                PublicCache(Path(folder), offline=True).get(address, 'f' * 64)
            self.assertEqual(PublicCache(Path(folder), offline=True).get(address, expected), raw)

    def test_reject_wrong_patch_and_non_data_path(self):
        record = {'version': '16.24', 'dataPath': 'data/16.24-20261220-90cf685f75ee',
                  'dataDate': '2026-12-20', 'allMatches': 49582740}
        self.assertEqual(current_kit({'versions': [record]}, '16.24')['allMatches'], 49582740)
        with self.assertRaises(ValueError):
            current_kit({'versions': [record]}, '16.25')
        with self.assertRaises(ValueError):
            current_kit({'versions': [dict(record, dataPath='data/../unrelated')]}, '16.24')


if __name__ == '__main__':
    unittest.main()
