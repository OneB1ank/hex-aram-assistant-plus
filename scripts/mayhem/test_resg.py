import unittest
from resg import normalize


class ResgTests(unittest.TestCase):
    def test_isolated_counts_and_corrupt_records(self):
        seed = {'augments': dict.fromkeys('123'), 'items': dict.fromkeys('456'), 'excludedAugmentIds': ['3']}
        detail = {'ra': [[1, 1, 200, 100, 5000], [2, 1, 200, 30, 9000]]}
        routes = [[[4, 5, 6], 100, 5555], [[4, 4, 5], 101, 6000], [[4, 6, 5], 301, 5000]]
        rows = [[1, ids, n, w, 5000, 0, 12, routes] for ids, n, w in [
            ([1, 2], 300, 150), ([2, 1], 200, 100), ([1, 2], 500, 101), ([1, 3], 300, 150),
            ([1, 1], 400, 200), ([2, 9], 220, 110)]]
        result = normalize(seed, detail, rows)
        self.assertEqual(result['singles'], [['1', 200, .5]])
        self.assertEqual(result['pairs'], [[['1', '2'], 300, .5]])
        self.assertEqual(result['equipment'], {'1-2': [[['4', '5', '6'], 100, .5555]]})
