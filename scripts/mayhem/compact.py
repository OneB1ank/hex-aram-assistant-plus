"""Normalize independent samples without converting rounded rates into synthetic wins."""
from math import isfinite, sqrt
import re


def positive(value):
    return type(value) is int and 0 < value <= 1_000_000_000


def fraction(value):
    return type(value) in (int, float) and 0 <= value <= 1


def observed(row, threshold=100, count='sampleCount'):
    n = row.get(count)
    return positive(n) and n >= threshold and fraction(row.get('winRate'))


def singles(rows, allowed, threshold=100):
    seen = set()
    result = []
    for row in sorted((s for s in rows if observed(s, threshold)), key=lambda s: -s['sampleCount']):
        key = str(row['id'])
        if key in allowed and key not in seen:
            seen.add(key)
            result.append([key, row['sampleCount'], row['winRate']])
    return result


def combinations(rows, allowed, count=2):
    names, total, cutoff = ('ids', 'games', 151) if count == 3 else ('augmentIds', 'sampleCount', 100)
    seen = set()
    result = []
    for row in sorted((s for s in rows if observed(s, cutoff, total)), key=lambda s: -s[total]):
        ids = tuple(sorted(map(str, row[names])))
        if len(ids) == count and len(set(ids)) == count and set(ids) <= allowed and ids not in seen:
            result.append([list(ids), row[total], row['winRate']])
            seen.add(ids)
    return result


def route_records(source, allowed):
    """Preserve one published record per ordered triple, without adding repeated counts."""
    picks = {}
    for style in source.get('archetypes', []):
        key = style['key']
        if not re.fullmatch('[a-z_]{1,32}', key):
            continue
        for profile in style.get('profiles', []):
            for row in profile.get('routes', []):
                if not observed(row):
                    continue
                order = tuple(str(item['id']) for item in row['purchaseOrder'])
                if len(order) != 3 or len(set(order)) != 3 or not set(order) <= allowed:
                    continue
                if order not in picks or row['sampleCount'] > picks[order][2]['sampleCount']:
                    picks[order] = (key, list(order), row)
    return sorted(picks.values(), key=lambda r: -r[2]['sampleCount'])


def ordered_builds(source, allowed):
    """A small, style-diverse pool for live recommendations. Full tables load on demand."""
    by_games = [[style, ids, row['sampleCount'], row['winRate']]
                for style, ids, row in route_records(source, allowed)]
    # One leading example per style, then the most played alternatives.
    leaders = {}
    for row in by_games:
        leaders.setdefault(row[0], row)
    leading = list(leaders.values())
    return sorted((leading + [r for r in by_games if r not in leading])[:12], key=lambda r: -r[2])


def build_view(orders, purchases, allowed):
    slots = purchases.get('slots', {})
    return {'routes': ordered_builds(orders, allowed),
            'slots': [singles(slots.get(str(k), []), allowed)[:6] for k in range(1, 7)]}


def build_views(source, allowed, cards):
    orders = {str(r['augmentId']): r for r in source.get('builds', [])}
    items = {str(r['augmentId']): r for r in source.get('items', [])}
    result = {}
    for key in sorted((orders.keys() | items.keys()) & cards):
        view = build_view(orders.get(key, {}), items.get(key, {}), allowed)
        if (view['routes'] or any(view['slots']) or
                singles(items.get(key, {}).get('all', []), allowed)):
            result[key] = view
    return result


def combat_profile(stats):
    fields = ['physicalDamageToChampions', 'magicDamageToChampions', 'trueDamageToChampions',
              'healsOnTeammates', 'damageShieldedOnTeammates', 'timeCcingOthers']
    games = stats['sampleCount']
    values = [stats[name] for name in fields]
    if (not positive(games) or games < 1000 or not all(
            type(n) in (int, float) and isfinite(n) and 0 <= n <= 1_000_000 for n in values)
            or values[0] + values[1] <= 0):
        raise ValueError('bad champion statistics')
    return [games, *values]


def skill_orders(rows, hero):
    # Udyr's R is a fourth basic stance. Do not apply the exception to other heroes.
    pattern = r'[QWER](?:>[QWER]){2,3}' if hero == '77' else r'[QWE](?:>[QWE]){2}'
    valid = []
    for row in rows:
        order = row.get('order')
        if (not isinstance(order, str) or not re.fullmatch(pattern, order)
                or not observed(row) or not fraction(row.get('pickRate'))):
            continue
        keys = order.split('>')
        if len(set(keys)) == len(keys):
            valid.append([order, row['sampleCount'], row['winRate'], row['pickRate']])
    return sorted(valid, key=lambda r: -r[1])[:6]


def card_pool(seed):
    return set(seed['augments']).difference(map(str, seed.get('excludedAugmentIds', [])))


def normalize_hero(seed, key, detail, routes, pearl):
    if key not in seed['heroes'] or str(detail['champion']['id']) != key:
        raise ValueError('champion mismatch')
    cards = card_pool(seed)
    items = set(seed['items'])
    augments = detail['augments']
    stages = augments['stages']
    trios = combinations((pearl or {}).get('trios', []), cards, 3)
    triple_ids = {card for ids, _, _ in trios for card in ids}
    global_singles = [dict(r, sampleCount=r.get('games')) for r in (pearl or {}).get('augments', [])]
    data = {
        'heroId': key,
        'pairs': combinations(detail.get('augmentCombinations', []), cards),
        'trios': trios,
        'trioSingles': singles(global_singles, triple_ids),
        'overall': singles(augments.get('all', []), cards),
        'stages': {s: singles(stages.get(s, []), cards) for s in '1234'},
        'skills': skill_orders(detail.get('skills', []), key),
        'general': build_view(detail['builds'].get('filtered', {}), detail['items'].get('filtered', {}), items),
        'builds': build_views(routes, items, cards),
    }
    return data, combat_profile(detail['champion']['stats'])


def estimate(row):
    n, wins = row.get('games'), row.get('wins')
    if not positive(n) or n < 3000 or type(wins) is not int or not 0 <= wins <= n:
        return None
    rate = wins / n
    return rate, rate * (1 - rate) / n


def compare_bands(seed, high, casual):
    """A conservative descriptive filter. Do not treat overlapping populations as a trial."""
    result = {hero: [] for hero in seed['heroes']}
    cards = card_pool(seed)
    for hero, rows in result.items():
        left, right = high[1].get(hero, {}), casual[1].get(hero, {})
        for card in sorted(left.keys() & right.keys() & cards):
            values = [estimate(row) for row in (left[card], high[0].get(hero, {}),
                                                 right[card], casual[0].get(hero, {}))]
            if not all(values):
                continue
            a, b, c, d = [v[0] for v in values]
            shift = abs((a - b) - (c - d))
            if shift >= .02 and shift >= 3 * sqrt(sum(v[1] for v in values)):
                rows.append([card, left[card]['games'], right[card]['games'],
                             round(a - b, 6), round(c - d, 6)])
        rows.sort(key=lambda row: -abs(row[3] - row[4]))
    return result
