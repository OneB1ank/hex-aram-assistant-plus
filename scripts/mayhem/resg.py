"""Read a pinned public ResG snapshot as JSON. Never evaluate downloaded JS."""
from io import BytesIO
import hashlib
import json
import zipfile

from compact import card_pool, positive

PATCH = '16.24'
DATE = '2026-12-22'
SIZE = 8596398
DIGEST = '8ebf1c0be978923496dced7cd4e5b4d3006a257fbe4b020bd6d2eae803be4bbc'
URL = 'https://github.com/XuehangXu0907/lobby-buddy-data/releases/download/data/resg-16.24.zip'


def archive(path, seed):
    if seed['meta']['patch'] != PATCH or seed['meta']['mode'] != 'normal' or path.stat().st_size != SIZE:
        raise ValueError('incompatible ResG snapshot')
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != DIGEST:
        raise ValueError('ResG snapshot digest mismatch')
    return zipfile.ZipFile(BytesIO(raw))


def read_module(z, hero, suffix):
    path = f'api/v1/versions/{PATCH}/champions/{hero}{suffix}.js'
    if not hero.isdecimal() or z.getinfo(path).file_size > 4 * 1024 * 1024:
        raise ValueError('invalid ResG module')
    return json.loads(z.read(path).decode().removeprefix('export default ').strip().removesuffix(';'))


def measured(n, wins, rate):
    return (positive(n) and n >= 100 and type(wins) is int and 0 <= wins <= n
            and type(rate) is int and 0 <= rate <= 10000 and abs(rate - wins * 10000 / n) <= 1)


def normalize(seed, detail, pairs):
    allowed = card_pool(seed)
    singles = [[str(key), n, r / 10000] for key, _, n, w, r, *_ in detail['ra']
               if str(key) in allowed and measured(n, w, r)]
    best, equipment = {}, {}
    for _, ids, n, w, r, _, _, routes in pairs:
        keys = sorted(map(str, ids))
        if len(keys) != 2 or len(set(keys)) != 2 or set(keys) - allowed or not measured(n, w, r):
            continue
        name = '-'.join(keys)
        if name in best and best[name][1] >= n:
            continue
        best[name] = [keys, n, r / 10000]
        equipment.pop(name, None)
        samples = {}
        for items, count, rate in routes:
            order = tuple(map(str, items))
            if (len(order) == 3 and len(set(order)) == 3 and set(order) <= seed['items'].keys()
                    and positive(count) and 100 <= count <= n and type(rate) is int and 0 <= rate <= 10000
                    and (order not in samples or samples[order][1] < count)):
                samples[order] = [list(order), count, rate / 10000]
        if samples:
            equipment[name] = sorted(samples.values(), key=lambda row: -row[1])[:5]
    return dict(date=DATE, singles=singles, pairs=sorted(best.values(), key=lambda row: -row[1]),
                equipment=equipment)


def supplement(z, seed, hero):
    detail = read_module(z, hero, '')
    if str(detail['champion']['id']) != hero:
        raise ValueError('ResG hero mismatch')
    return normalize(seed, detail, read_module(z, hero, '.ac')['2'])
