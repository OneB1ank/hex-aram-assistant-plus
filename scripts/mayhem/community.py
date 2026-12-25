"""Build an optional, attributed index of patch popularity and editorial guides.

Data: arammayhem.com https://arammayhem.com/data/ (CC BY 4.0).
This index is for the desktop lookup only. It is never passed to the scoring engine.
"""
import argparse
from collections import Counter, defaultdict
from datetime import date
import json
from pathlib import Path
import re
import unicodedata

from collect import ROOT
from sources import PublicCache, COMMUNITY, atomic

# Bind this edition explicitly. Do not infer future patch names by adding ten.
EDITION = '26.24'
SEED_VERSION = '16.24'
LICENSE = 'https://creativecommons.org/licenses/by/4.0/'
SOURCE = 'https://arammayhem.com/data/'


def label(s):
    # Keep punctuation such as the ! that distinguishes the two Jinx augments.
    return re.sub(r'[\s·-]+', '', unicodedata.normalize('NFKC', s))


def sample(row):
    p, rank, prior = row.get('pickRate'), row.get('pickRateRank'), row.get('previousPickRate')

    def percentage(n):
        return type(n) in (int, float) and 0 <= n <= 100

    if not percentage(p) or type(rank) is not int or rank < 1:
        return None
    if prior is not None and not percentage(prior):
        return None
    return [p, rank, prior]


def resolve_card(row, cards):
    name = label(row['name']['zh-CN'])
    key = row['augmentId']
    if key.startswith('quest_'):
        name = name.removeprefix('任务:')
    # Translations differ. Require an independently identifiable asset or matching effect.
    if key == 'ultra_hydra' and name == '究极九头蛇':
        if cards.get('2141', {}).get('iconUrl', '').endswith('/ultrahydra_large.png'):
            name = '终极九头蛇'
    if key == 'double_defense' and name == '双重防御':
        if '护盾变得更强并且受益于目标的已损失生命值' in cards.get('2144', {}).get('desc', ''):
            name = '加固护盾'
    ids = [i for i, card in cards.items()
           if row['rarity'] == card['rarity'] and label(card['name']) == name]
    return ids[0] if len(ids) == 1 else None


def normalize(seed, champions, augments, catalog):
    if seed['meta'].get('patch') != SEED_VERSION or seed['meta'].get('mode') != 'normal':
        raise ValueError('wrong seed version for community reference')
    meta = champions['meta']
    if (meta.get('patch') != EDITION or not meta.get('releaseId') or
            meta.get('statsDateSource') != 'release' or meta != augments['meta']):
        raise ValueError('different statistics editions')
    for source in (champions, augments, catalog):
        if (source['schemaVersion'] != 1 or source.get('source') != SOURCE or
                source.get('licenseUrl') != LICENSE or
                source['meta'].get('releaseId') != meta['releaseId']):
            raise ValueError('unexpected source, license or release')
    previous = meta.get('comparedTo') or {}
    if previous.get('patch') != '26.23' or previous.get('statsDateSource') not in ('release', 'estimated'):
        raise ValueError('unexpected comparison period')
    edition = date.fromisoformat(meta['statsDate'])
    if date.fromisoformat(previous['statsDate']) >= edition:
        raise ValueError('unexpected snapshot order')

    heroes, hero_keys = {}, {}
    for row in champions['rows']:
        key = row['championId']
        ids = [i for i, hero in seed['heroes'].items()
               if hero['alias'].casefold() == key.casefold() and hero['title'] == row['name']['zh-CN']]
        rate = sample(row)
        if len(ids) == 1 and rate:
            if ids[0] in heroes:
                raise ValueError('duplicate hero')
            heroes[ids[0]] = rate
            hero_keys[key] = ids[0]

    pool = {k: v for k, v in seed['augments'].items() if k not in seed.get('excludedAugmentIds', [])}
    matches = []
    for row in augments['rows']:
        values = sample(row)
        if not values or row.get('retiredPatch'):
            continue
        ident = resolve_card(row, pool)
        if ident:
            matches.append((ident, row['augmentId'], row['name']['zh-CN'], values))
    ids = Counter(entry[0] for entry in matches)
    keys = Counter(entry[1] for entry in matches)
    stats, by_key = {}, {}
    for ident, key, name, values in matches:
        if ids[ident] == 1 and keys[key] == 1:
            stats[ident] = values
            by_key[key] = (ident, name)

    guides = defaultdict(list)
    seen = set()
    for row in catalog['rows']:
        hero = hero_keys.get(row['championId'])
        title, tags = row['slug'], row.get('types', [])
        # The slug may still be a working title. Only use the site's published URL.
        link = re.fullmatch(r'https://arammayhem\.com/combo/([a-z0-9-]{1,160})/', row.get('url') or '')
        if not link:
            continue
        key = link[1]
        cards, names = row['augmentIds'], row['augmentNames']
        if (not hero or not 1 <= len(cards) <= 4 or len(names) != len(cards)
                or len(set(cards)) != len(cards) or 'bug' in tags or 'bug' in title.lower()
                or not re.fullmatch(r'[a-z0-9\u3400-\u9fff!_-]{1,128}', title) or key in seen):
            continue
        if any(k not in by_key or by_key[k][1] != n.get('zh-CN') for k, n in zip(cards, names)):
            continue
        seen.add(key)
        # These are the editor's labels. Never attach a rate or infer a joint sample.
        tag = next((t for t in ('trap', 'entertainment', 'blackTech', 'god', 'strong') if t in tags), '')
        guides[hero].append([[by_key[k][0] for k in cards], tag, key])

    return {'source': SOURCE, 'license': LICENSE, 'seedVersion': SEED_VERSION, 'patch': EDITION,
            'date': edition.isoformat(), 'release': meta['releaseId'], 'previousPatch': previous['patch'],
            'previousEstimated': previous['statsDateSource'] == 'estimated',
            'heroes': heroes, 'augments': stats, 'guides': dict(guides)}


def build(args):
    cache = PublicCache(args.cache, offline=not args.fetch)
    seed = json.loads((ROOT / 'resources' / 'seed-data' / 'seed-bundle.json').read_bytes())

    def get(file):
        return json.loads(cache.get(COMMUNITY + file + '.json', refresh=args.refresh))

    folder = EDITION.replace('.', '-') + '/'
    data = normalize(seed, get(folder + 'champions'), get(folder + 'augments'), get('latest/combos'))
    if len(data['heroes']) != len(seed['heroes']) or not data['guides'] or not data['augments']:
        raise ValueError('incomplete edition, review the source before replacing the index')
    if args.output.suffix != '.json':
        raise ValueError('expected a .json index')
    content = json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()
    atomic(args.output, content + b'\n')
    print('Data: arammayhem.com', data['release'], len(data['heroes']), 'heroes,',
          len(data['augments']), 'augments,', sum(map(len, data['guides'].values())),
          'editorial guides for', len(data['guides']), 'heroes')


if __name__ == '__main__':
    tool = argparse.ArgumentParser(description=__doc__)
    tool.add_argument('--cache', type=Path, required=True)
    tool.add_argument('--output', type=Path, required=True)
    tool.add_argument('--fetch', action='store_true', help='allow fetching sources absent from cache')
    tool.add_argument('--refresh', action='store_true', help='refresh a cached edition with --fetch')
    build(tool.parse_args())
