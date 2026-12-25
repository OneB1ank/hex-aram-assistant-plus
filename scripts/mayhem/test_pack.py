import gzip
import hashlib
import json
from pathlib import PureWindowsPath
import struct
import unittest

from pack import encode_pack, pack_location


class Pack(unittest.TestCase):
    def test_windows_location(self):
        seed = PureWindowsPath(r'G:\测试目录\resources\seed-data\seed-bundle.json')
        self.assertEqual(pack_location(seed), seed.parent / 'mayhem.hbm')

    def test_seek_to_one_champion_and_validate_digest(self):
        base = {'patch': '16.24', 'mode': 'normal', 'seq': 29}
        records = [('22', {'heroId': '22'}, [3456, 1, 1, 0, 0, 0, 1]),
                   ('157', {'heroId': '157', 'skills': []}, [1234, 1, 2, 0, 0, 0, 1])]
        blob = encode_pack(base, records)
        self.assertEqual(blob[:4], b'HBM1')
        start = 8 + struct.unpack('<I', blob[4:8])[0]
        directory = json.loads(blob[8:start])
        offset, size, digest, stats = directory['heroes']['157']
        chunk = blob[start+offset:start+offset+size]
        self.assertEqual(hashlib.sha256(chunk).hexdigest(), digest)
        self.assertEqual(json.loads(gzip.decompress(chunk))['heroId'], '157')
        self.assertEqual(stats[0], 1234)
        self.assertEqual(directory['seq'], 29)
        self.assertEqual(encode_pack(base, records), blob)
        with self.assertRaises(ValueError):
            encode_pack(base, records * 2)


if __name__ == '__main__':
    unittest.main()
