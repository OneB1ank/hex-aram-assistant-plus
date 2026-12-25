import gzip
import hashlib
import json
import struct
import unittest

from catalog import purchase_catalog
from pack import encode_pack
from test_compact import seed, detail


def catalog_seed():
    value = seed()
    for key in ('1052', '4642', '3006', '3158', '3100', '3089', '6655'):
        value['items'][key] = {'types': ['Boots'] if key in ('3006', '3158') else []}
    return value


def row(key, games=543):
    return {'id': int(key), 'sampleCount': games, 'winRate': .4567}


def route_data():
    order = [{'id': key} for key in [4005, 3118, 4628]]
    recommended = {
        'sampleCount': 119416, 'winRate': .4147, 'purchaseOrder': order,
        'starters': [{'items': [{'id': 1052}, {'id': 4642}], 'sampleCount': 86301, 'winRate': .4148},
                     {'items': [{'id': 1052}, {'id': 999999}], 'sampleCount': 102, 'winRate': .32}],
        'boots': [{'item': {'id': 0}, 'sampleCount': 86637, 'winRate': .421},
                  {'item': {'id': 3158}, 'sampleCount': 31033, 'winRate': .3974}],
        'laterItems': [{'item': {'id': 3100}, 'sampleCount': 1713, 'winRate': .5038},
                       {'item': {'id': 3089}, 'sampleCount': 99, 'winRate': .91}]}
    return {'builds': [{'augmentId': 1373, 'archetypes': [{'key': 'ap', 'profiles': [
        {'routes': [recommended, recommended]}]}]}],
        'items': [{'augmentId': 1373,
                   'all': [row('4005', 456000), row('3118', 123000), row('123456')],
                   'slots': {'1': [row(k, n + 200) for n, k in enumerate(catalog_seed()['items'])],
                             '2': [row('3158', 9800)]}},
                  {'augmentId': 2087, 'all': [row('4628', 2594)]},
                  {'augmentId': 3176, 'all': [row('4005', 809)]}]}


class Catalog(unittest.TestCase):
    def test_raw_items_and_orders_stay_out_of_the_default_and_single_card_tables(self):
        hero = detail()
        hero['items']['filtered'] = {'all': [row('3118', 1256)]}
        hero['items']['unfiltered'] = {'all': [row('4005', 7654), row('3118', 1344)],
                                      'slots': {'3': [row('4005', 2187)]}}
        hero['builds']['unfiltered'] = route_data()['builds'][0]
        pages = dict(purchase_catalog(catalog_seed(), '22', hero, route_data()))
        base = pages['general']
        self.assertEqual(base['all'], [['3118', 1256, .4567]])
        self.assertEqual(base['slots'][2], [])
        raw = base['unfiltered']
        self.assertEqual(set(raw), {'all', 'slots', 'routes'})
        self.assertEqual(raw['all'], [['4005', 7654, .4567], ['3118', 1344, .4567]])
        self.assertEqual(raw['slots'][2], [['4005', 2187, .4567]])
        self.assertEqual(raw['routes'][0][2], 119416)
        self.assertNotIn('unfiltered', pages['1373'])
        self.assertNotIn('unfiltered', dict(purchase_catalog(catalog_seed(), '22', detail(), {}))['general'])

    def test_full_position_pool_and_nested_route_observations(self):
        rows = dict(purchase_catalog(catalog_seed(), '22', detail(), route_data()))
        self.assertEqual(set(rows), {'1373', '2087', 'general'})
        data = rows['1373']
        self.assertEqual(data['heroId'], '22')
        self.assertEqual(data['augmentId'], '1373')
        self.assertEqual(len(data['routes']), 1)
        self.assertEqual(len(data['slots']), 6)
        self.assertEqual(len(data['slots'][0]), len(catalog_seed()['items']))
        self.assertEqual(data['slots'][1], [['3158', 9800, .4567]])
        self.assertEqual(data['all'], [['4005', 456000, .4567], ['3118', 123000, .4567]])
        self.assertEqual(data['routes'][0][:4], ['ap', ['4005', '3118', '4628'], 119416, .4147])
        extras = data['routes'][0][4]
        self.assertEqual(extras['starters'], [[['1052', '4642'], 86301, .4148]])
        self.assertEqual(extras['boots'], [['3158', 31033, .3974]])
        self.assertEqual(extras['later'], [['3100', 1713, .5038]])
        self.assertIsNone(rows['general']['augmentId'])
        self.assertEqual(rows['2087']['slots'], [[], [], [], [], [], []])

    def test_snapshot_includes_equipment_only_cards(self):
        from compact import build_views, card_pool
        value = catalog_seed()
        views = build_views(route_data(), set(value['items']), card_pool(value))
        self.assertIn('2087', views)
        self.assertEqual(views['2087']['routes'], [])
        self.assertNotIn('3176', views)

    def test_match_boots_by_exact_order_without_guessing_an_unobserved_pairing(self):
        from catalog import overview_boots
        pages = dict(purchase_catalog(catalog_seed(), '22', detail(), route_data()))
        table = pages['1373']
        route = table['routes'][0][:4]
        data = {'routes': [route]}
        self.assertEqual(overview_boots(data, table), {'4005-3118-4628': ['3158', 31033, .3974]})
        data['routes'] = [[route[0], route[1][::-1], *route[2:]]]
        self.assertEqual(overview_boots(data, table), {})
        table['routes'][0][4]['boots'] = []
        self.assertEqual(overview_boots({'routes': [route]}, table), {})

    def test_catalog_is_separate_from_hot_hero_view_and_individually_seekable(self):
        def blob():
            records = [('22', {'heroId': '22'}, [3456, 1, 1, 0, 0, 0, 1],
                        purchase_catalog(catalog_seed(), '22', detail(), route_data()))]
            return encode_pack({'patch': '16.24', 'mode': 'normal', 'seq': 29}, records)
        data = blob()
        self.assertEqual(blob(), data)
        start = 8 + struct.unpack('<I', data[4:8])[0]
        header = json.loads(data[8:start])

        def decode(loc):
            offset, size, digest = loc[:3]
            compressed = data[start + offset:start + offset + size]
            self.assertEqual(hashlib.sha256(compressed).hexdigest(), digest)
            return json.loads(gzip.decompress(compressed))

        self.assertEqual(decode(header['heroes']['22']), {'heroId': '22'})
        catalog = decode(header['catalogs']['22'])
        self.assertNotIn('3176', catalog)
        self.assertEqual(decode(catalog['1373'])['routes'][0][2], 119416)
        self.assertEqual(decode(catalog['2087'])['all'], [['4628', 2594, .4567]])


if __name__ == '__main__':
    unittest.main()
