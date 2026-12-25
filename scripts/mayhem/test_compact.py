"""The examples exercise source semantics, not any particular real user's history."""
import unittest
from compact import normalize_hero, compare_bands


def seed():
    return {'meta': {'patch': '16.24', 'mode': 'normal', 'seq': 29},
            'heroes': {'22': {'id': '22'}},
            'items': dict.fromkeys(['3118', '4005', '4628'], {}),
            'augments': dict.fromkeys(['1373', '2087', '2018', '3176'], {}),
            'excludedAugmentIds': ['3176']}


def detail():
    return {'champion': {'id': 22, 'stats': {
                'sampleCount': 7253645, 'physicalDamageToChampions': 12679,
                'magicDamageToChampions': 13218, 'trueDamageToChampions': 1270,
                'healsOnTeammates': 114, 'damageShieldedOnTeammates': 0, 'timeCcingOthers': 61.2}},
            'augmentCombinations': [
                {'augmentIds': [1373, 2087], 'sampleCount': 53036, 'winRate': .6425},
                {'augmentIds': [2087, 3176], 'sampleCount': 151, 'winRate': .5},
                {'augmentIds': [2087, 2087], 'sampleCount': 1000, 'winRate': .8}],
            'augments': {'stages': {'1': [{'id': 2087, 'sampleCount': 98654, 'winRate': .564}]}},
            'items': {}, 'builds': {}}


class Samples(unittest.TestCase):
    def test_round_pairs_trios_not_combined_or_fabricated(self):
        pearl = {'augments': [{'id': 1373, 'games': 50132, 'winRate': .4458}], 'trios': [{'ids': [1373, 2018, 2087], 'games': 223, 'winRate': .8744},
                           {'ids': [1373, 2018, 2087], 'games': 20, 'winRate': 1.0}]}
        hero, profile = normalize_hero(seed(), '22', detail(), {}, pearl)
        self.assertEqual(profile, [7253645, 12679, 13218, 1270, 114, 0, 61.2])
        self.assertEqual(hero['trioSingles'], [['1373', 50132, .4458]])
        self.assertEqual(hero['pairs'], [[['1373', '2087'], 53036, .6425]])
        self.assertEqual(hero['trios'], [[['1373', '2018', '2087'], 223, .8744]])
        self.assertEqual(hero['stages']['1'], [['2087', 98654, .564]])
        self.assertEqual(hero['stages']['4'], [])

    def test_observed_purchase_order_takes_precedence_over_display_set(self):
        routes = {'builds': [{'augmentId': 1373, 'archetypes': [
            {'key': 'ap', 'profiles': [{'itemSet': [{'id': 3118}, {'id': 4005}, {'id': 4628}],
                'routes': [{'purchaseOrder': [{'id': 4005}, {'id': 3118}, {'id': 4628}],
                            'sampleCount': 119416, 'winRate': .4147}]}]}]}],
            'items': [{'augmentId': 1373, 'slots': {
                      '1': [{'id': 4005, 'sampleCount': 292100, 'winRate': .4265}],
                      '3': [{'id': 3118, 'sampleCount': 3, 'winRate': 1.0}]}}]}
        hero, _ = normalize_hero(seed(), '22', detail(), routes, None)
        view = hero['builds']['1373']
        self.assertEqual(view['routes'], [['ap', ['4005', '3118', '4628'], 119416, .4147]])
        self.assertEqual(view['slots'][0], [['4005', 292100, .4265]])
        self.assertEqual(view['slots'][2], [])
        self.assertEqual(hero['trios'], [])

    def test_only_udyr_has_four_rankable_basic_spells(self):
        stats = detail()
        stats['skills'] = [dict(order=order, sampleCount=900, winRate=.478, pickRate=.04)
                           for order in ['R>W>E>Q', 'R>W>E', 'Q>R>Q', 'W>Q>E>R>R', 'Q>R>Z']]
        pool = seed()
        ordinary, _ = normalize_hero(pool, '22', stats, {}, None)
        self.assertEqual(ordinary['skills'], [])
        pool['heroes']['77'] = {'id': '77'}
        stats['champion']['id'] = 77
        udyr, _ = normalize_hero(pool, '77', stats, {}, None)
        self.assertEqual([r[0] for r in udyr['skills']], ['R>W>E>Q', 'R>W>E'])

    def test_partial_skill_data_and_round_bases_remain_separate(self):
        raw = detail()
        raw['augments']['all'] = [{'id': 2087, 'sampleCount': 384962, 'winRate': .5571}]
        raw['skills'] = [{'order': 'Q>W>E', 'sampleCount': 12345, 'winRate': .466, 'pickRate': .154},
                         {'order': 'E>Q>Q', 'sampleCount': 12000, 'winRate': .8, 'pickRate': .1}]
        raw['augments']['stages']['2'] = [{'id': 2087, 'sampleCount': 1.5, 'winRate': .56},
                                         {'id': 2087, 'sampleCount': 150, 'winRate': 1.2}]
        hero, _ = normalize_hero(seed(), '22', raw, {}, None)
        self.assertEqual(hero['skills'], [['Q>W>E', 12345, .466, .154]])
        self.assertEqual(hero['overall'], [['2087', 384962, .5571]])
        self.assertEqual(hero['stages']['2'], [])

    def test_band_compare_uses_own_hero_baselines_and_limits_small_samples(self):
        def part(wins, card_wins):
            return ({'22': {'games': 100000, 'wins': wins}}, {'22': {
                '1373': {'games': 10000, 'wins': card_wins},
                '2018': {'games': 14, 'wins': 12}}})
        high = part(60000, 6100)
        casual = part(40000, 4100)
        self.assertEqual(compare_bands(seed(), high, casual)['22'], [])
        diff = compare_bands(seed(), high, part(40000, 3500))['22']
        self.assertEqual(diff, [['1373', 10000, 10000, .01, -.05]])


if __name__ == '__main__':
    unittest.main()
