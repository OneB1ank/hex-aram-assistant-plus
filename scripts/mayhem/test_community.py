"""Tests use synthetic samples only and never access the statistics site."""
from copy import deepcopy
import unittest

import community


def file(rows, directory=False):
    meta = {'releaseId': 'website:release'}
    if not directory:
        meta.update(patch='26.24', statsDate='2026-12-23', statsDateSource='release',
                    comparedTo={'patch': '26.23', 'statsDate': '2026-12-09', 'statsDateSource': 'estimated'})
    return {'schemaVersion': 1, 'source': 'https://arammayhem.com/data/',
            'licenseUrl': 'https://creativecommons.org/licenses/by/4.0/',
            'meta': meta, 'rows': rows}


def heat(**values):
    return dict(name={'zh-CN': '大法师'}, pickRate=39.98, previousPickRate=39.85,
                pickRateRank=14, pickRateChange=0.13, **values)


def fixtures():
    seed = {'meta': {'patch': '16.24', 'mode': 'normal'},
            'heroes': {'22': {'alias': 'Ashe', 'title': '寒冰射手'}},
            'augments': {'2087': {'name': '大法师', 'rarity': 'prismatic'},
                         '1322': {'name': '罪恶快感', 'rarity': 'gold'},
                         '3004': {'name': '罪恶快感！', 'rarity': 'gold'},
                         '1152': {'name': '钢化你心', 'rarity': 'gold'},
                         '1200': {'name': '已下架', 'rarity': 'gold'}},
            'excludedAugmentIds': ['1200']}
    hero = heat(championId='Ashe')
    hero.update(name={'zh-CN': '寒冰射手'}, pickRate=14.57, previousPickRate=15.16,
                pickRateRank=1, pickRateChange=-0.59)
    cards = [dict(heat(augmentId=key, rarity=tier), name={'zh-CN': name})
             for key, name, tier in [('archmage', '大法师', 'prismatic'),
                                    ('quest_steel_your_heart', '任务：钢化你心', 'gold'),
                                    ('a', '罪恶快感！', 'gold'), ('b', '罪恶快感', 'gold'),
                                    ('c', '已下架', 'gold')]]
    combo = {'comboId': 11, 'slug': 'ashe-archmage', 'championId': 'Ashe', 'types': ['trap'],
             'url': 'https://arammayhem.com/combo/ashe-archmage/',
             'augmentIds': ['archmage', 'a'], 'augmentNames': [cards[0]['name'], cards[2]['name']]}
    return seed, file([hero]), file(cards), file([combo], directory=True)


class CommunityTest(unittest.TestCase):
    def test_same_edition_separate_metrics_and_same_name_punctuation(self):
        result = community.normalize(*fixtures())
        self.assertEqual(result['heroes']['22'], [14.57, 1, 15.16])
        self.assertEqual(result['augments']['2087'], [39.98, 14, 39.85])
        self.assertEqual(set(result['augments']), {'2087', '1322', '3004', '1152'})
        self.assertEqual(result['guides']['22'], [[['2087', '3004'], 'trap', 'ashe-archmage']])
        self.assertEqual(result['previousPatch'], '26.23')
        self.assertTrue(result['previousEstimated'])

    def test_uses_the_published_path_even_when_the_slug_is_an_old_title(self):
        inputs = fixtures()
        entry = inputs[3]['rows'][0]
        entry['slug'] = 'ashe-测试标题'
        entry['url'] = 'https://arammayhem.com/combo/ashe-archmage-11/'
        self.assertEqual(community.normalize(*inputs)['guides']['22'][0][2], 'ashe-archmage-11')
        for url in ('https://example.org/combo/ashe/', 'https://arammayhem.com/combo/../',
                    'https://arammayhem.com/combo/ashe/?other=1', '', None):
            entry['url'] = url
            self.assertFalse(community.normalize(*inputs)['guides'])

    def test_refuse_different_versions_or_unlicensed_data(self):
        for i, change in [(1, {'patch': '26.23'}), (2, {'releaseId': 'other'}),
                          (2, {'statsDate': '2026-12-11'}), (3, {'releaseId': 'other'})]:
            inputs = fixtures()
            inputs[i]['meta'].update(change)
            with self.assertRaises(ValueError):
                community.normalize(*inputs)
        for i, key in [(0, 'meta'), (1, 'source'), (2, 'licenseUrl'), (3, 'schemaVersion')]:
            inputs = fixtures()
            inputs[i][key] = {'patch': '16.25', 'mode': 'normal'} if i == 0 else 'changed'
            with self.assertRaises(ValueError):
                community.normalize(*inputs)

    def test_no_guessed_cards_no_partial_sets_no_bug_tips(self):
        for edit in ({'augmentIds': ['archmage', 'retired']}, {'augmentIds': ['a', 'a']},
                     {'augmentIds': ['a', 'b', 'c', 'd', 'e']}, {'types': ['bug']},
                     {'championId': 'unknown'}, {'slug': '../path'}, {'slug': 'https://other'},
                     {'augmentNames': [{'zh-CN': '大法师'}, {'zh-CN': '不一致'}]}):
            inputs = fixtures()
            inputs[3]['rows'][0].update(edit)
            self.assertFalse(community.normalize(*inputs)['guides'])
        for change in ({'rarity': 'gold'}, {'retiredPatch': '26.23'}, {'pickRate': -1},
                       {'pickRateRank': 0}, {'previousPickRate': 250}, {'pickRate': True}):
            inputs = fixtures()
            inputs[2]['rows'][0].update(change)
            result = community.normalize(*inputs)
            self.assertFalse(result['guides'])
            self.assertNotIn('2087', result['augments'])

    def test_ambiguous_or_wrong_hero_is_never_substituted(self):
        seed, heroes, cards, combos = fixtures()
        seed['augments']['8888'] = deepcopy(seed['augments']['2087'])
        self.assertNotIn('2087', community.normalize(seed, heroes, cards, combos)['augments'])
        heroes['rows'][0]['name']['zh-CN'] = 'other'
        result = community.normalize(seed, heroes, cards, combos)
        self.assertFalse(result['heroes'])
        self.assertFalse(result['guides'])


if __name__ == '__main__':
    unittest.main()
