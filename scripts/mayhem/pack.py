"""Build a seekable, compressed Mayhem supplement, entirely from a frozen local cache."""
import argparse
from collections import Counter
import gzip
import hashlib
import json
from itertools import chain
from pathlib import Path
import struct

import resg
from catalog import catalog_counts, overview_boots, purchase_catalog
from collect import ROOT, roster
from compact import normalize_hero, compare_bands
from sources import (PublicCache, atomic, band_table, hero_source, manifests, pearl_source)


def pack_location(seed):
    return seed.with_name('mayhem.hbm')


def packed(data):
    return json.dumps(data, sort_keys=True, ensure_ascii=False,
                      allow_nan=False, separators=(',', ':')).encode()


def encode_pack(metadata, records):
    directory, catalogs, chunks = {}, {}, bytearray()

    def block(value):
        raw = packed(value)
        zipped = gzip.compress(raw, compresslevel=6, mtime=0)
        if len(raw) > 1024 * 1024 or len(zipped) > 256 * 1024:
            raise ValueError('record too large')
        entry = [len(chunks), len(zipped), hashlib.sha256(zipped).hexdigest()]
        chunks.extend(zipped)
        return entry

    for hero, data, profile, *tables in records:
        if hero in directory or data['heroId'] != hero or len(tables) > 1:
            raise ValueError('duplicate or invalid hero ' + hero)
        directory[hero] = [*block(data), profile]
        if tables:
            pages = {}
            for key, page in tables[0]:
                if (page['heroId'] != hero or key in pages or
                        (page['augmentId'] or 'general') != key):
                    raise ValueError('mismatched purchase data')
                pages[key] = block(page)
            catalogs[hero] = block(pages)
    header = packed(dict(metadata, heroes=directory, catalogs=catalogs))
    if not directory or len(header) > 256 * 1024:
        raise ValueError('invalid directory size')
    return b'HBM1' + struct.pack('<I', len(header)) + header + chunks


def record_counts(data):
    rows = data['builds'].values()
    return {'heroes': 1, 'pairs': len(data['pairs']), 'trios': len(data['trios']),
            'skills': len(data['skills']), 'bandShifts': len(data['bands']),
            'stages': sum(len(r) for r in data['stages'].values()),
            'generalRoutes': len(data['general']['routes']), 'routeBoots': len(data['routeBoots']),
            'augmentBuilds': len(data['builds']),
            'augmentRoutes': sum(len(view['routes']) for view in rows),
            'augmentSlots': sum(len(slot) for view in rows for slot in view['slots'])}


def build(args):
    seed_path = ROOT / 'resources' / 'seed-data' / 'seed-bundle.json'
    seed = json.loads(seed_path.read_bytes())
    out = args.output or pack_location(seed_path)
    if out.suffix != '.hbm' or (args.ids != ['roster'] and out.resolve() == pack_location(seed_path).resolve()):
        raise ValueError('use a separate .hbm output for partial builds')
    cache = PublicCache(args.cache)
    kit, pearl, hexd = manifests(cache, seed)
    archive = resg.archive(args.resg, seed) if args.resg else None

    def band(key):
        return tuple(band_table(cache, hexd, key, table) for table in ('heroes', 'hero_augments'))

    bands = compare_bands(seed, band('high'), band('casual'))
    ids = roster(seed, args.ids)
    counts, coverage = Counter(), Counter()
    metadata = {'patch': hexd['patch'], 'mode': hexd['mode'], 'seq': hexd['seq'],
                'kitDate': kit['dataDate'], 'kitMatches': kit['allMatches'], 'kitPath': kit['dataPath'],
                'trioVersion': pearl['dataVersion'], 'trioDate': pearl['generatedAt'][:10],
                'sources': ['https://aramkit.cn/', 'https://aramgg.com/',
                            'https://github.com/pearljamx/league-assistant-cn/tree/aramgg-data',
                            'https://github.com/czgreat/aramhex-data']}

    if archive:
        metadata.update(resgDate=resg.DATE, resgDigest=resg.DIGEST)
        metadata['sources'].extend(['https://resg.top/', resg.URL])

    general_counts, augmented_counts, raw_counts = Counter(), Counter(), Counter()

    def details(key, detail, routes):
        for card, table in purchase_catalog(seed, key, detail, routes):
            group = general_counts if card == 'general' else augmented_counts
            group.update(catalog_counts(table))
            if 'unfiltered' in table:
                raw_counts.update(catalog_counts(table['unfiltered']))
            yield card, table

    def records():
        for index, key in enumerate(ids, 1):
            detail = hero_source(cache, kit, key)
            routes = hero_source(cache, kit, key, routes=True)
            trio_source = pearl_source(cache, pearl, key)
            hero, profile = normalize_hero(seed, key, detail, routes, trio_source)
            hero['bands'] = bands[key]
            pages = details(key, detail, routes)
            general = next(pages)
            if general[0] != 'general':
                raise ValueError('missing unconditioned purchase table')
            hero['routeBoots'] = overview_boots(hero['general'], general[1])
            summary = record_counts(hero)
            if archive:
                extra = resg.supplement(archive, seed, key)
                hero['resg'] = extra
                existing = {tuple(row[0]) for row in hero['pairs']}
                summary['resgPairs'] = len(extra['pairs'])
                summary['additionalPairs'] = sum(tuple(row[0]) not in existing for row in extra['pairs'])
                summary['pairBuilds'] = sum(map(len, extra['equipment'].values()))
            counts.update(summary)
            coverage.update({name: 1 for name, value in summary.items() if value})
            if index % 10 == 0:
                print('normalized', index, '/', len(ids), flush=True)
            yield key, hero, profile, chain((general,), pages)

    blob = encode_pack(metadata, records())
    atomic(out, blob)
    summary = {'sources': metadata, 'counts': counts, 'heroCoverage': coverage,
               'generalCatalog': general_counts, 'augmentCatalog': augmented_counts,
               'unfilteredCatalog': raw_counts,
               'bytes': len(blob), 'sha256': hashlib.sha256(blob).hexdigest()}
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    if args.report:
        if args.report.suffix != '.json':
            raise ValueError('expected .json report')
        atomic(args.report, packed(summary))


if __name__ == '__main__':
    tool = argparse.ArgumentParser(description=__doc__)
    tool.add_argument('--cache', type=Path, required=True)
    tool.add_argument('--output', type=Path)
    tool.add_argument('--resg', type=Path, help='verified local ResG ZIP for 16.24')
    tool.add_argument('--report', type=Path)
    tool.add_argument('ids', nargs='+', help='numeric hero IDs, or roster')
    build(tool.parse_args())
