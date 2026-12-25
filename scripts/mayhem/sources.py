"""Low-rate, resumable imports of published game statistics. Never runs in the app."""
import gzip
import hashlib
import io
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

KIT = 'https://data.aramkit.cn/'
PEARL = 'https://raw.githubusercontent.com/pearljamx/league-assistant-cn/aramgg-data/'
HEX = 'https://raw.githubusercontent.com/czgreat/aramhex-data/main/'
COMMUNITY = 'https://arammayhem.com/data/v1/'
MAX_BYTES = 32 * 1024 * 1024


def current_kit(manifest, patch):
    for row in manifest.get('versions', []):
        if row.get('version') != patch:
            continue
        stamp = date.fromisoformat(row['dataDate']).strftime('%Y%m%d')
        path = 'data/' + patch + '-' + stamp + '-'
        data_path = row['dataPath']
        if (data_path.startswith(path) and re.fullmatch('[0-9a-f]{8,32}', data_path[len(path):])
                and isinstance(row['allMatches'], int) and row['allMatches'] > 0):
            return row
    raise ValueError('No matching ARAMKit snapshot for ' + patch)


def checked(data, expected=None):
    if len(data) > MAX_BYTES:
        raise ValueError('oversize public resource')
    if expected and hashlib.sha256(data).hexdigest() != expected:
        raise ValueError('published digest mismatch')
    if not isinstance(json.loads(data), dict):
        raise ValueError('expected a JSON object')
    return data


def request_json(url):
    if not url.startswith((KIT, PEARL, HEX, COMMUNITY)):
        raise ValueError('unexpected statistics host')
    req = urllib.request.Request(url, headers={
        'Accept': 'application/json', 'Accept-Encoding': 'gzip',
        'User-Agent': 'HexBuddy/1.1 public-stats-offline-build (personal, non-commercial)',
    })
    with urllib.request.urlopen(req, timeout=35) as response:
        if not response.geturl().startswith((KIT, PEARL, HEX, COMMUNITY)):
            raise ValueError('unexpected redirect')
        data = response.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError('oversize response')
        if response.headers.get('Content-Encoding') == 'gzip':
            with gzip.GzipFile(fileobj=io.BytesIO(data)) as payload:
                data = payload.read(MAX_BYTES + 1)
        return data


def atomic(destination, data):
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + '.partial')
    temporary.write_bytes(data)
    temporary.replace(destination)


class PublicCache:
    def __init__(self, directory: Path, offline=True):
        self.directory = directory
        self.offline = offline
        self.after = {}

    def get(self, url, expected=None, *, refresh=False):
        if expected and not re.fullmatch('[0-9a-f]{64}', expected):
            raise ValueError('bad hash')
        key = hashlib.sha256(url.encode()).hexdigest()
        path = self.directory / key[:2] / (key + '.json.gz')
        if self.offline or not refresh:
            try:
                with gzip.open(path) as reader:
                    return checked(reader.read(MAX_BYTES + 1), expected)
            except FileNotFoundError:
                # Do not stat each cached file before opening it on a shared drive.
                pass
            except (ValueError, OSError, EOFError):
                if self.offline:
                    raise
        if self.offline:
            raise ValueError('missing cached snapshot: ' + url)
        host = urllib.parse.urlsplit(url).hostname
        delay = 30 if host == 'data.aramkit.cn' else 3
        for attempt in range(3):
            time.sleep(max(0, self.after.get(host, 0) - time.monotonic()))
            self.after[host] = time.monotonic() + delay
            try:
                payload = checked(request_json(url), expected)
                atomic(path, gzip.compress(payload, compresslevel=3, mtime=0))
                return payload
            except urllib.error.HTTPError as exc:
                if exc.code not in (500, 502, 503, 504) or attempt == 2:
                    raise
            except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
                if attempt == 2:
                    raise
                print('temporary connection issue', host, type(exc).__name__, flush=True)
            self.after[host] += (attempt + 1) * 30
        raise RuntimeError('unreachable')


def manifests(cache, seed, refresh=False):
    meta = seed['meta']
    if meta['mode'] != 'normal' or not re.fullmatch(r'\d{2}\.\d{1,2}', meta['patch']):
        raise ValueError('normal Mayhem data required')
    kit = current_kit(json.loads(cache.get(KIT + 'data/versions.json', refresh=refresh)), meta['patch'])
    pearl = json.loads(cache.get(PEARL + 'manifest.json', refresh=refresh))
    if pearl.get('schema') != 1 or pearl.get('gamePatch') != meta['patch']:
        raise ValueError('check PEARLJAM HEX version')
    hexd = json.loads(cache.get(HEX + 'latest.json', refresh=refresh))
    if (hexd['mode'] != meta['mode'] or hexd['patch'] != meta['patch']
            or hexd['seq'] != meta['seq'] or hexd['path'] != 'patches/' + meta['patch'] + '/normal'):
        raise ValueError('refresh the AramHex base snapshot first')
    return kit, pearl, hexd


def band_table(cache, hexd, group, table):
    name = f'bands/{group}/{table}.json'
    return json.loads(cache.get(HEX + hexd['path'] + '/' + name, hexd['files'][name]['sha256']))


def hero_source(cache, kit, hero, routes=False):
    if not re.fullmatch(r'[1-9]\d{0,4}', hero):
        raise ValueError('invalid hero')
    name = hero + ('-single-augments' if routes else '') + '.json'
    address = KIT + kit['dataPath'] + '/stats/all/champion-details/' + name
    data = json.loads(cache.get(address))
    if not routes and str(data['champion']['id']) != hero:
        raise ValueError('hero mismatch: ' + hero)
    return data


def pearl_source(cache, pearl, hero):
    entry = pearl['champions'].get(hero)
    if not entry or entry['dataVersion'] != pearl['dataVersion']:
        return None
    if not re.fullmatch(r'[1-9]\d{0,4}', hero) or entry['file'] != 'champions/' + hero + '.json':
        raise ValueError('unexpected PEARLJAM HEX file')
    raw = cache.get(PEARL + entry['file'], entry['sha256'])
    data = json.loads(raw)
    if (len(raw) != entry['bytes'] or str(data.get('championId')) != hero
            or data.get('dataVersion') != pearl['dataVersion'] or data.get('gamePatch') != pearl['gamePatch']):
        raise ValueError('PEARLJAM HEX source version mismatch')
    return data
