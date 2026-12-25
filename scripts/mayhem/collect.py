"""Fetch once at build time. Keep the HTTP cache outside the app and source tree."""
import argparse
import json
import time
import urllib.error
from pathlib import Path

from sources import PublicCache, band_table, hero_source, manifests, pearl_source

ROOT = Path(__file__).resolve().parents[2]


def roster(seed, ids):
    if not ids:
        raise ValueError('specify hero ids or explicitly select the roster')
    if ids == ['roster']:
        popular = ['22', '157', '81', '54', '13', '222', '99', '53', '4', '21', '236', '1']
        ids = popular + sorted(seed['heroes'], key=lambda k: -seed['heroes'][k]['games'])
    if not all(k.isdecimal() and k in seed['heroes'] for k in ids):
        raise ValueError('unknown hero')
    return list(dict.fromkeys(ids))


def collect(args):
    seed = json.loads((ROOT / 'resources' / 'seed-data' / 'seed-bundle.json').read_bytes())
    ids = roster(seed, args.ids)
    cache = PublicCache(args.cache, offline=False)
    kit, pearl, hexd = manifests(cache, seed, refresh=args.refresh)
    print('ARAMKit', kit['dataDate'], 'PEARLJAM', pearl['dataVersion'], 'AramHex', hexd['seq'], flush=True)
    for group in ('casual', 'high'):
        for table in ('heroes', 'hero_augments'):
            band_table(cache, hexd, group, table)
    failed = []
    for i, key in enumerate(ids, 1):
        try:
            detail = hero_source(cache, kit, key)
            alt = pearl_source(cache, pearl, key)
            items = hero_source(cache, kit, key, routes=True)
        except urllib.error.HTTPError as exc:
            if exc.code in (403, 429) or len(failed) >= 3:
                raise
            failed.append(key)
            print('deferred', key, exc.code, flush=True)
            continue
        except (ValueError, urllib.error.URLError, ConnectionError, TimeoutError) as exc:
            failed.append(key)
            print('deferred', key, str(exc)[:140], flush=True)
            if len(failed) >= 4:
                raise
            continue
        print(time.strftime('%H:%M:%S'), f'{i}/{len(ids)}', key,
              'pairs', len(detail.get('augmentCombinations', [])),
              'trios', len((alt or {}).get('trios', [])),
              'builds', len(items.get('builds', [])), flush=True)
    if failed:
        raise RuntimeError('check source availability before resuming: ' + ','.join(failed))


if __name__ == '__main__':
    tool = argparse.ArgumentParser(description=__doc__)
    tool.add_argument('--cache', type=Path, required=True)
    tool.add_argument('--refresh', action='store_true', help='recheck manifests before importing a new release')
    tool.add_argument('ids', nargs='+', help='numeric hero IDs, or roster for an offline personal build')
    collect(tool.parse_args())
