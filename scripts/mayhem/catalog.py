"""Individual, seekable champion or champion-plus-one-augment purchase tables."""
from compact import card_pool, observed, route_records, singles


def route_examples(row, allowed, boots):
    """Each breakdown conditions on this particular ordered triple, never on its siblings."""
    starters = {}
    total = row['sampleCount']
    for sample in row.get('starters', []):
        if not observed(sample) or sample['sampleCount'] > total:
            continue
        ids = [str(item['id']) for item in sample['items']]
        if not (1 <= len(ids) <= 6 and set(ids) <= allowed):
            continue
        # Multiple copies are valid. Order within a starting kit is immaterial.
        key = tuple(sorted(ids))
        if key not in starters or starters[key][1] < sample['sampleCount']:
            starters[key] = [ids, sample['sampleCount'], sample['winRate']]

    def secondary(name, pool, cap):
        records = []
        for sample in row.get(name, []):
            if observed(sample) and sample['sampleCount'] <= total:
                records.append(dict(sample, id=sample['item']['id']))
        return singles(records, pool)[:cap]

    return {'starters': sorted(starters.values(), key=lambda r: -r[1])[:3],
            'boots': secondary('boots', boots, 3),
            'later': secondary('laterItems', allowed - boots, 6)}


def purchase_catalog(seed, key, detail, routes):
    if str(detail['champion']['id']) != key or key not in seed['heroes']:
        raise ValueError('champion mismatch')
    cards = card_pool(seed)
    allowed = set(seed['items'])
    boots = {i for i, item in seed['items'].items() if 'Boots' in item.get('types', [])}
    orders = {str(row['augmentId']): row for row in routes.get('builds', [])}
    items = {str(row['augmentId']): row for row in routes.get('items', [])}

    def page(source, equipment, card):
        related = []
        for style, ids, row in route_records(source, allowed):
            related.append([style, ids, row['sampleCount'], row['winRate'],
                            route_examples(row, allowed, boots)])
        slots = equipment.get('slots', {})
        return {'heroId': key, 'augmentId': card, 'routes': related,
                'all': singles(equipment.get('all', []), allowed),
                'slots': [singles(slots.get(str(i), []), allowed) for i in range(1, 7)]}

    general = page(detail['builds'].get('filtered', {}), detail['items'].get('filtered', {}), None)
    # Keep both released populations separate. Only the expanded champion page needs the raw data.
    if 'unfiltered' in detail['items'] and 'unfiltered' in detail['builds']:
        raw = page(detail['builds']['unfiltered'], detail['items']['unfiltered'], None)
        if raw['routes'] or raw['all'] or any(raw['slots']):
            general['unfiltered'] = {name: raw[name] for name in ('routes', 'slots', 'all')}
    yield 'general', general
    for card in sorted((set(orders) | set(items)) & cards):
        data = page(orders.get(card, {}), items.get(card, {}), card)
        if data['routes'] or data['all'] or any(data['slots']):
            yield card, data


def overview_boots(general, table):
    """Match the same ordered triple. Never attach the hero's overall shoe to a route."""
    candidates = {tuple(row[1]): row for row in table['routes']}
    result = {}
    for route in general['routes']:
        match = candidates.get(tuple(route[1]))
        if match and match[:4] == route and match[4]['boots']:
            result['-'.join(route[1])] = match[4]['boots'][0]
    return result


def catalog_counts(data):
    return {'groups': 1, 'allItems': len(data['all']), 'orders': len(data['routes']),
            'positions': sum(len(slot) for slot in data['slots']),
            **{name: sum(len(route[4][name]) for route in data['routes'])
               for name in ('starters', 'boots', 'later')}}
