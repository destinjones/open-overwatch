# Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
"""Build the GitHub Pages site: the current main branch at the root, plus a frozen copy of the newest released versions
(older ones point at their release zip).

    python .github/build_site.py [out_dir]          (default: _site)

- Root: everything committed at HEAD except bulky sources the site never loads (brand/source, brand/blend) and the
  dev-only folders (tests, browser-test snapshots, working notes, the Workers' source, promo clips).
- /v/<tag>/: the app files of the newest ARCHIVE_KEEP `v*` tags, taken straight from git (git archive), so recent
  versions keep working exactly as released without storing copies in the repo. Each copy costs ~30 MB of the 1 GB
  Pages limit, so older tags get a small page in their place that points at their GitHub release zip.
- /versions.json: the list the landing page reads for its version picker and version history (every tag; the older
  ones with no map/globe/solar, only their zip).
- /sw.js: the service worker (the installable app), stamped with this build's version and commit so every published
  version is a new worker and the pages offer a reload. Archived versions never get a worker of their own.
- /sitemap-pages.xml: the repo's list of pages, each <lastmod> set to the day that page last changed in git (sitemap.xml
  is a sitemap index naming it and sitemap-sky.xml, the city sky pages that pages.yml adds after this script).
- /data/tle/<group>.txt: a copy of each CelesTrak satellite group the apps use (the workflow also runs every 6 h to
  refresh it). The website reads these instead of CelesTrak, which firewalls networks that download too often; the
  download version falls back to them when CelesTrak fails.
"""
import re, io, json, os, socket, subprocess, sys, tarfile, time, urllib.parse, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '_site'))
SKIP_ROOT = ('brand/source/', 'brand/blend/', '.github/', 'brand/models/previews/',
             'test/', 'e2e/', 'notes/', 'relay/', 'mcp-worker/', 'brand/clip/',
             'types/', 'tsconfig.json', 'tsconfig.workers.json', 'eslint.config.mjs', 'playwright.config.mjs')   # dev tools' configs   # dev-only: no page loads these
# ...except these, which a page does load: the Solar view's "Accuracy vs NASA JPL" table (src/solar/nerd.js). Archived
# versions and the download version fetch it from the site root too (src/core/assets.js), so it must stay here.
KEEP_ROOT = ('test/fixtures/horizons_2026-10-02.json',)
ARCHIVE_KEEP = 6   # releases kept online under /v/<tag>/; older ones are their release zip (see online_tags)
RELEASES = 'https://github.com/destinjones/open-overwatch/releases'
SITE_BUDGET = 900 * 1000 * 1000   # warn above this; .github/workflows/pages.yml fails at 950 MB (GitHub's limit: 1 GB)
# everything an archived app loads at run time (missing ones are skipped per tag); keep in sync with what the pages fetch.
# solar.html's big data/textures (data/solar, brand/textures/planets, sky_equirect) are NOT copied per version: the page
# falls back to the site root for them, which keeps each archived version small. The two data files are here because
# tags up to v0.9.2.17 read them with no such fallback (2D map: Light pollution, country outlines); about 2 MB per version.
APP_PATHS = ['open-overwatch.html', 'globe.html', 'solar.html', 'tonight.html', 'manifest.webmanifest', 'README.txt', 'src', 'data/lightpollution.bin', 'data/borders.json', 'brand/emblem', 'brand/fonts', 'brand/hero', 'brand/sprites',
             'brand/models', 'brand/textures/night', 'brand/textures/earth_fx_8k.jpg', 'brand/textures/earth_fx_4k.jpg', 'brand/textures/earth_fx_2k.jpg',
             'brand/textures/sky', 'brand/textures/sky_1k', 'brand/social/og-1200x630.png',
             'brand/social/screen-narrow.jpg', 'brand/social/screen-wide.jpg']
SKIP_VERSION = ('brand/models/previews/', 'brand/sprites/raw/')
# every group globe.html (LAYERS sat:) and open-overwatch.html (Sats.GROUPS) can ask for
TLE_GROUPS = ['stations', 'visual', 'last-30-days', 'military', 'radar', 'gps-ops', 'glo-ops', 'galileo', 'beidou',
              'weather', 'goes', 'resource', 'science', 'iridium-NEXT', 'geo', 'oneweb', 'starlink',
              'cosmos-2251-debris', 'iridium-33-debris', 'fengyun-1c-debris', 'active']
SOCRATES_CSV = 'https://celestrak.org/SOCRATES/sort-minRange.csv'
SOCRATES_KEEP = 300    # the closest upcoming conjunctions, for the globe's close-approach list


def git(*args, binary=False):
    r = subprocess.run(['git', *args], cwd=ROOT, capture_output=True, check=True)
    return r.stdout if binary else r.stdout.decode('utf-8', 'replace').strip()


def exists(ref, path):
    return subprocess.run(['git', 'cat-file', '-e', f'{ref}:{path}'], cwd=ROOT, capture_output=True).returncode == 0


def published(name, skip, keep=()):
    """Whether a path from git archive goes on the site: not under a skipped prefix, unless keep names it. Folders end
    in '/' (tarfile drops it; extract adds it back), so a skipped folder isn't left behind empty."""
    return name in keep or not name.startswith(skip)


def extract(ref, paths, dest, skip, keep=()):
    data = git('archive', '--format=tar', ref, '--', *paths, binary=True)
    with tarfile.open(fileobj=io.BytesIO(data)) as t:   # a kept file's folders are made as it is extracted
        members = [m for m in t.getmembers() if published(m.name + '/' if m.isdir() else m.name, skip, keep)]
        t.extractall(dest, members=members, filter='data')
    return len(members)


def version_key(tag):
    """'v0.9.2.10' -> (0, 9, 2, 10), so v0.9.2.10 is newer than v0.9.2.9 (as git's -v:refname sorts them)."""
    return tuple(int(n) for n in re.findall(r'\d+', tag))


def online_tags(tags, keep=ARCHIVE_KEEP):
    """The tags whose full copy stays online under /v/<tag>/: the newest `keep` by version number. The rest are retired:
    a small page in place of their copy and a zip link in versions.json."""
    return set(sorted(tags, key=version_key, reverse=True)[:max(0, keep)])


def retired_page(tag):
    """The page left at /v/<tag>/<page>.html once a version's copy is no longer hosted, so old shared links still lead
    somewhere: its release zip and notes on GitHub, and the current site. No script, nothing else to load."""
    import html
    t, q = html.escape(tag), urllib.parse.quote(tag)
    return ('<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n'
            '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">\n'
            f'<meta name="robots" content="noindex"><title>Open Overwatch {t}</title>\n'
            '<style>body{margin:0;padding:48px 16px;background:#05070a;color:#d8dee6;font:16px/1.6 system-ui,sans-serif}'
            'main{max-width:560px;margin:0 auto}a{color:#7fd1ff}h1{font-size:22px;line-height:1.3}</style></head>\n'
            f'<body><main><h1>Open Overwatch {t} is no longer online</h1>\n'
            f'<p>The website keeps the newest {ARCHIVE_KEEP} releases online. This one is still a download: '
            f'<a href="{RELEASES}/download/{q}/open-overwatch.zip">open-overwatch.zip for {t}</a> '
            f'(unzip it and open the page in a browser), with its <a href="{RELEASES}/tag/{q}">release notes</a>.</p>\n'
            '<p><a href="../../index.html#launch">The current version and the recent ones</a></p>\n'
            '</main></body></html>\n')


def dir_size(path):
    return sum(os.path.getsize(os.path.join(d, f)) for d, _, files in os.walk(path) for f in files)


SITE = 'https://destinjones.github.io/open-overwatch/'


def stamp_worker(root):
    """sw.js says BUILD = 'dev' in git; the site's copy names the version (OW_VERSION) and the commit, so a published
    version changes the worker's bytes (browsers then install it and the pages offer a reload) while the 6-hourly data
    rebuilds of the same commit leave it byte for byte the same (no prompt)."""
    path = os.path.join(root, 'sw.js')
    if not os.path.exists(path):
        return None
    with open(os.path.join(root, 'src', 'map', 'version.js'), encoding='utf-8') as f:
        m = re.search(r"const OW_VERSION = '([0-9A-Za-z.\-]+)'", f.read())
    build = (m.group(1) if m else 'unknown') + '+' + git('rev-parse', '--short=10', 'HEAD')
    with open(path, encoding='utf-8') as f:
        src = f.read()
    stamped = src.replace("const BUILD = 'dev';", f"const BUILD = '{build}';", 1)
    if stamped == src:
        raise SystemExit("sw.js: the line const BUILD = 'dev'; was not found; the worker would never update")
    with open(path, 'w', encoding='utf-8', newline='') as f:
        f.write(stamped)
    return build


def fix_archived_links(root):
    """Links in an archived version that would break: old tags still name the GitHub account's old name (cwbhood,
    renamed to destinjones on 2026-10-06; GitHub Pages doesn't redirect the old address), and their pages link to the
    landing page, the about page and the city sky pages, which aren't archived, so those point back at the site root."""
    for dirpath, _, files in os.walk(root):
        for name in files:
            if not name.endswith(('.html', '.js', '.json', '.webmanifest', '.txt', '.css', '.xml')):
                continue
            path = os.path.join(dirpath, name)
            with open(path, 'rb') as f:
                data = f.read()
            fixed = data.replace(b'cwbhood', b'destinjones')
            if name.endswith('.html') and dirpath == root:
                for page in (b'index.html', b'about.html', b'sky/'):
                    fixed = fixed.replace(b'href="' + page, b'href="../../' + page)
            if fixed != data:
                with open(path, 'wb') as f:
                    f.write(fixed)


APP_PAGES = ('globe.html', 'solar.html', 'open-overwatch.html', 'tonight.html')


def date_sitemap(path, last_change=None):
    """sitemap-pages.xml's <loc> list stays hand-written; each <lastmod> is rewritten to the day its page last changed in git
    (a <loc> ending in / is that folder's index.html), so crawlers are never told a page is older than it is. The app pages
    also count their modules and data, which change far more often than the HTML shell."""
    last_change = last_change or (lambda page: git('log', '-1', '--format=%cs', '--', page, *(('src', 'data') if page in APP_PAGES else ())))
    if not os.path.exists(path):
        return 0
    with open(path, encoding='utf-8') as f:
        xml = f.read()
    n = 0

    def fix(m):
        nonlocal n
        page = m.group(2)[len(SITE):] if m.group(2).startswith(SITE) else None
        if page is None:
            return m.group(0)
        day = last_change(page + 'index.html' if page == '' or page.endswith('/') else page)
        if not re.match(r'^\d{4}-\d\d-\d\d$', day or ''):
            return m.group(0)
        n += 1
        return m.group(1) + day + m.group(3)
    xml = re.sub(r'(<url><loc>([^<]+)</loc><lastmod>)[^<]*(</lastmod>)', fix, xml)
    with open(path, 'w', encoding='utf-8', newline='') as f:
        f.write(xml)
    return n


def last_good(rel, timeout=30):
    """The copy the live site serves right now (bytes), or None. A source that refuses this build (CelesTrak timing out on
    GitHub's runners did that on 2026-10-06: every group FAILED and the deploy wiped the mirror) must not take the
    previous good copy down with it: visitors would otherwise go to the source directly, 20 downloads each."""
    try:
        req = urllib.request.Request(SITE + rel, headers={'User-Agent': 'open-overwatch site build (github.com/destinjones/open-overwatch)'})
        return urllib.request.urlopen(req, timeout=timeout).read()
    except Exception:
        return None


def keep_last(path, rel, what):
    """After a failed refresh: write the live site's current copy of rel to path, if it has one. True if kept."""
    old = last_good(rel)
    if not old:
        return False
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(old)
    print(f'{what}: kept the live site\'s copy ({len(old)} bytes)')
    return True


def tle_epoch_ms(l1):
    """A TLE line 1's element-set epoch (columns 19-32, YYDDD.DDDDDDDD, UTC) in ms since 1970, or None."""
    try:
        yy, doy = int(l1[18:20]), float(l1[20:32])
    except ValueError:
        return None
    import calendar
    year = 2000 + yy if yy < 57 else 1900 + yy
    return round((calendar.timegm((year, 1, 1, 0, 0, 0)) + (doy - 1) * 86400) * 1000)


def newest_epoch(txt):
    """The newest element-set epoch (ms) in a group's text, or None."""
    eps = [e for e in (tle_epoch_ms(l) for l in txt.splitlines() if l.startswith('1 ') and len(l) >= 32) if e]
    return max(eps) if eps else None


def iso_utc(ms):
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(ms / 1000))


# ---- CelesTrak's CSV (OMM fields) -> TLE lines. A TLE has five columns for the catalogue number and CelesTrak's TLE format stops
# at 69999, so everything launched since about the middle of 2026 (numbers from 100000 up: crew ships too) is only in the
# newer formats. The site keeps its files as TLEs, which every reader here knows, with those numbers in "Alpha-5"
# (100158 -> A0158). src/core/tle.js has the same writer for the download version; test/tle.test.mjs holds the two together.
OMM_NEED = ('OBJECT_NAME', 'OBJECT_ID', 'EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY',
            'NORAD_CAT_ID', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT')
ALPHA5 = 'ABCDEFGHJKLMNPQRSTUVWXYZ'   # 10..33 (100000-339999); I and O are skipped


def alpha5(n):
    """A catalogue number as a TLE's five columns: 5 -> '00005', 100158 -> 'A0158'. ValueError past 339999."""
    if not 0 < n < 340000:
        raise ValueError(f'catalogue number {n} does not fit a TLE')
    return f'{n:05d}' if n < 100000 else ALPHA5[n // 10000 - 10] + f'{n % 10000:04d}'


def tle_exp(x):
    """x as a TLE's eight-column 'assumed decimal' number: 0.00030535 -> ' 30535-3'."""
    if not abs(x) < 1e9:
        raise ValueError(f'{x} does not fit a TLE')
    m, e = f'{abs(x):.4e}'.split('e')   # five digits: 3.0535, -04
    digits, e = m.replace('.', ''), int(e) + 1
    if x == 0 or e < -9:
        return ' 00000+0'
    return f"{'-' if x < 0 else ' '}{digits}{'-' if e < 0 else '+'}{abs(e)}"


def tle_line(body):
    """The line's first 68 columns plus its checksum (the digits' sum, a minus counting 1, modulo 10)."""
    if len(body) != 68:
        raise ValueError(f'TLE line of {len(body)} columns')
    return body + str(sum(int(c) if c.isdigit() else c == '-' for c in body if c.isascii()) % 10)


def omm_to_tle(r):
    """One CSV row -> 'NAME\\n1 ...\\n2 ...\\n'. ValueError or KeyError for a row that is not a usable element set."""
    import datetime
    num = lambda k: float(r[k])
    sat = alpha5(int(r['NORAD_CAT_ID']))
    m = re.match(r'^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,9}))?Z?$', r['EPOCH'].strip())
    if not m:
        raise ValueError('epoch ' + r['EPOCH'][:40])
    day = datetime.date(int(m[1]), int(m[2]), int(m[3]))
    ns = (int(m[4]) * 3600 + int(m[5]) * 60 + int(m[6])) * 10 ** 9 + int((m[7] or '0').ljust(9, '0'))
    frac = (ns + 432000) // 864000   # 1e-8 of a day
    if frac >= 10 ** 8:   # the last half millisecond of a day rounds into the next
        day += datetime.timedelta(days=1); frac -= 10 ** 8
    if not 1957 <= day.year <= 2056:
        raise ValueError('epoch ' + r['EPOCH'][:40])
    o = re.match(r'^(\d\d)(\d\d)-(\d{3})([A-Z]{0,3})$', (r.get('OBJECT_ID') or '').strip())
    intl = (o[2] + o[3] + o[4]).ljust(8) if o else ' ' * 8
    mm, ecc, inc, dot = num('MEAN_MOTION'), num('ECCENTRICITY'), num('INCLINATION'), num('MEAN_MOTION_DOT')
    angles = [num(k) for k in ('RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY')]
    if not (0 < mm < 20 and 0 <= ecc < 1 and 0 <= inc <= 180 and abs(dot) < 1 and all(-360 <= a <= 360 for a in angles)):
        raise ValueError(f'elements out of range for {r["NORAD_CAT_ID"]}')
    raan, argp, ma = (f'{a % 360:8.4f}' for a in angles)
    count = lambda k, mod: int(float(r.get(k) or 0)) % mod
    dot8 = min(99999999, round(abs(dot) * 1e8))
    cls = (r.get('CLASSIFICATION_TYPE') or 'U').strip()[:1] or 'U'
    l1 = (f"1 {sat}{cls} {intl} {day.year % 100:02d}{day.timetuple().tm_yday:03d}.{frac:08d} "
          f"{'-' if dot < 0 and dot8 else ' '}.{dot8:08d} {tle_exp(num('MEAN_MOTION_DDOT'))} {tle_exp(num('BSTAR'))} {count('EPHEMERIS_TYPE', 10)} {count('ELEMENT_SET_NO', 10000):4d}")
    l2 = f"2 {sat} {inc:8.4f} {raan} {min(9999999, round(ecc * 1e7)):07d} {argp} {ma} {mm:11.8f}{count('REV_AT_EPOCH', 100000):5d}"
    name = re.sub(r'[\r\n]+', ' ', r['OBJECT_NAME'] or '').strip() or str(int(r['NORAD_CAT_ID']))
    return f'{name:<24}\n{tle_line(l1)}\n{tle_line(l2)}\n'


def csv_to_tles(text):
    """A CelesTrak FORMAT=CSV answer -> (TLE text, how many). ValueError when it is not that (an error page, missing columns), when it
    is cut off in its last row, or when more rows are broken than one, or 2 % in a long list: a half-broken answer must not replace
    a good copy. A row whose number is past 339999 cannot be written as a TLE; it is left out and not held against the rest."""
    import csv
    rows = csv.DictReader(io.StringIO(text.lstrip('\ufeff')))
    head = rows.fieldnames or []
    missing = [k for k in OMM_NEED if k not in head]
    if missing:
        raise ValueError('not CelesTrak CSV (no ' + ', '.join(missing[:3]) + '): ' + text[:80].strip())
    out, bad, big, total, cut = [], 0, 0, 0, False
    for r in rows:
        total += 1
        cut = None in r.values()   # fewer fields than the header
        try:
            out.append(omm_to_tle(r))
        except (ValueError, KeyError, TypeError, AttributeError):
            sat = (r.get('NORAD_CAT_ID') or '').strip()
            if not cut and re.fullmatch('[0-9]+', sat) and int(sat) > 339999:
                big += 1
            else:
                bad += 1
    if not out:
        raise ValueError('no element sets in the CSV')
    if cut:
        raise ValueError(f'the CSV is cut off in row {total}')
    if bad > max(1, total / 50):
        raise ValueError(f'{bad} of {total} CSV rows unusable')
    if bad or big:
        print(f'  {bad + big} of {total} CSV rows skipped' + (f' ({big} with a number past 339999)' if big else ''))
    return ''.join(out), len(out)


def count_tles(txt):
    """How many whole element sets (line 1 followed by line 2) a text holds."""
    return len(re.findall(r'^1 [^\n]{61,}\n2 [^\n]{60,}$', txt.replace('\r', ''), re.M))


def new_numbers(txt, now, max_days=14):
    """The entries of a TLE text whose number is in Alpha-5 and whose elements are under max_days old, as {number: entry}."""
    lines, out = [l.rstrip() for l in txt.splitlines()], {}
    for i in range(1, len(lines) - 1):
        if ALPHA5_LINE.match(lines[i]) and lines[i + 1].startswith('2 '):
            e = tle_epoch_ms(lines[i])
            if e and now * 1000 - e < max_days * 864e5:
                out[lines[i][2:7]] = '\n'.join(lines[i - 1:i + 2]) + '\n'
    return out


def fetch_text(url, timeout=90):
    req = urllib.request.Request(url, headers={'User-Agent': 'open-overwatch site build (github.com/destinjones/open-overwatch)'})
    return urllib.request.urlopen(req, timeout=timeout).read().decode('utf-8', 'replace')


# a group whose copy was this big does not lose 30 % in six hours: the answer is cut short (new launches come and go, so not that one)
SHORT_FROM, SHORT_SHARE = 50, 0.7
ALPHA5_LINE = re.compile(r'^1 [A-Z]\d{4}', re.M)


def mirror_tles(dest, fetch=None, last=None, pause=2, now=None):
    """Best effort. Each group is asked for once, as CSV, and written as TLE lines. Only when that answer is refused, malformed
    or much shorter than the copy online is the old FORMAT=TLE asked for too (it lacks the numbers from 100000 up, so those are
    carried over from the copy online); when both fail the group keeps the copy the live site already has, and only when
    there is none either is it missing from this build (the apps then try CelesTrak). An empty or broken answer is never written.
    index.json: {updated (this build), groups: {g: n}, kept: [g], epochs: {g: the group's newest element-set epoch}, oldest: the
    stalest group's}, so a kept copy shows its real age. fetch(url) -> text and last(rel) -> bytes | None are for the tests."""
    fetch, last, now = fetch or fetch_text, last or last_good, time.time() if now is None else now
    os.makedirs(dest, exist_ok=True)
    index = {'updated': iso_utc(now * 1000), 'groups': {}, 'kept': [], 'epochs': {}}
    try:
        before = json.loads((last('data/tle/index.json') or b'{}').decode('utf-8')).get('groups') or {}
    except (ValueError, AttributeError):
        before = {}
    epochs, down, refused = {}, False, 0   # down: after one timeout, stop waiting 90 s on every other group; refused: CSV refusals in a row
    timed_out = lambda e: isinstance(e, (TimeoutError, socket.timeout)) or 'timed out' in str(e)

    def is_short(g, n, was):
        return g != 'last-30-days' and isinstance(was, int) and was >= SHORT_FROM and n < was * SHORT_SHARE

    def download(g):
        """(text, count, note) from CelesTrak, or raises."""
        nonlocal down, refused
        if down:
            raise TimeoutError('skipped: CelesTrak timed out earlier in this build')
        url, csv_n = f'https://celestrak.org/NORAD/elements/gp.php?GROUP={g}&FORMAT=', 0
        why = 'CSV refused for three groups running'
        if refused < 3:
            try:
                txt, csv_n = csv_to_tles(fetch(url + 'CSV'))
                refused = 0
                if not is_short(g, csv_n, before.get(g)):
                    return txt, csv_n, ''
                why = f'CSV has {csv_n}, the copy online {before[g]}'
            except Exception as e:
                if timed_out(e):
                    down = True
                    raise
                refused += 1; why = f'CSV: {e}'
            time.sleep(pause)
        try:
            old = fetch(url + 'TLE').replace('\r', '')
        except Exception as e:
            down = down or timed_out(e)
            raise ValueError(f'{why}; TLE: {e}') from e
        n = count_tles(old)
        if n == 0:
            raise ValueError(f'{why}; no TLEs in the response: ' + old[:80].strip())
        five = csv_n - len(ALPHA5_LINE.findall(txt)) if csv_n else 0
        if five and abs(five - n) <= 0.05 * n:   # two separate answers agree on the numbers both can hold: the group really is that small now
            return txt, csv_n, ' (much smaller than before)'
        online = (last(f'data/tle/{g}.txt') or b'').decode('utf-8', 'replace')
        if is_short(g, n, count_tles(online) - len(ALPHA5_LINE.findall(online))):   # like with like: this format has the five-digit ones only
            raise ValueError(f'{why}; TLE has {n}')
        extra = new_numbers(online, now)
        if not old.endswith('\n'):
            old += '\n'
        return old + ''.join(extra.values()), n + len(extra), f' ({why}; TLE format, {len(extra)} new numbers carried over)'

    for g in TLE_GROUPS:
        path = os.path.join(dest, g + '.txt')
        try:
            txt, n, note = download(g)
            with open(path, 'w', encoding='utf-8', newline='\n') as f:
                f.write(txt)
            index['groups'][g] = n
            epochs[g] = newest_epoch(txt)
            print(f'tle {g}: {n}{note}')
        except Exception as e:
            old = last(f'data/tle/{g}.txt')
            txt = old.decode('utf-8', 'replace') if old else ''
            n = count_tles(txt)
            if n:
                with open(path, 'wb') as f:
                    f.write(old)
                index['groups'][g] = n
                index['kept'].append(g)
                epochs[g] = newest_epoch(txt)
                print(f'tle {g}: FAILED {e} -> kept the live site\'s copy ({n})')
            else:
                print(f'tle {g}: FAILED {e}')
        time.sleep(pause)   # be gentle with CelesTrak
    index['epochs'] = {g: iso_utc(ms) for g, ms in epochs.items() if ms}
    if index['epochs']:
        index['oldest'] = min(index['epochs'].values())
    for g in index['kept']:   # a kept copy is only as fresh as its elements: say so where the maintainer looks
        if epochs.get(g) and now * 1000 - epochs[g] > 48 * 3600e3:
            print(f'::warning::tle {g}: the kept copy\'s newest elements are from {iso_utc(epochs[g])}, over 48 h old (CelesTrak refused this build)')
    with open(os.path.join(dest, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, indent=1)
    return index


# Time travel: one copy of the element sets a day for 30 days, so a globe rewound to last week propagates the elements that
# were current then (src/core/history.js chooses per satellite). Starlink, OneWeb and "active" are left out (2.5 MB a day).
# Keep in sync with ARCHIVED_GROUPS and TLE_HISTORY_DAYS in src/core/history.js.
TLE_HISTORY_DAYS = 30
TLE_ARCHIVED = ['stations', 'visual', 'military', 'radar', 'gps-ops', 'glo-ops', 'galileo', 'beidou', 'weather', 'goes', 'resource', 'science',
                'iridium-NEXT', 'geo', 'cosmos-2251-debris', 'iridium-33-debris', 'fengyun-1c-debris']


def tle_snapshot(texts):
    """Group texts -> one bare two-line file, each catalogue number once (first group wins). Returns (text, count)."""
    seen, out = set(), []
    for txt in texts:
        lines = [l.rstrip() for l in txt.splitlines()]
        for i in range(len(lines) - 1):
            l1, l2 = lines[i], lines[i + 1]
            if l1.startswith('1 ') and l2.startswith('2 ') and len(l1) >= 64 and len(l2) >= 63:
                sat = l1[2:7].strip()
                if sat not in seen:
                    seen.add(sat); out.append(l1 + '\n' + l2 + '\n')
    return ''.join(out), len(out)


def archive_tles(tle_dir, kept=(), now=None, fetch=None, cache=None):
    """Best effort: data/tle/history/<YYYY-MM-DD>.txt for the last 30 UTC days and index.json {updated, groups, days: [{day, at
    (ms the copy was taken), n, bytes}]}. Earlier days come from `cache` (a folder the workflow keeps between runs, OO_TLE_HISTORY)
    or else from the live site; today's is made once, by the first build of the day whose fresh downloads cover at least
    half the archived groups (kept: groups whose copy this build couldn't refresh). Older days are pruned."""
    fetch = fetch or (lambda rel: last_good(rel))
    now = time.time() if now is None else now
    hist = os.path.join(tle_dir, 'history'); os.makedirs(hist, exist_ok=True)
    today = time.strftime('%Y-%m-%d', time.gmtime(now))
    cut = time.strftime('%Y-%m-%d', time.gmtime(now - (TLE_HISTORY_DAYS - 1) * 86400))

    def read(name):
        if cache and os.path.exists(os.path.join(cache, name)):
            with open(os.path.join(cache, name), 'rb') as f:
                return f.read()
        return fetch('data/tle/history/' + name)
    try:
        old = json.loads((read('index.json') or b'null').decode('utf-8'))
    except ValueError:
        old = None
    days = {}
    for d in (old or {}).get('days', []) if isinstance(old, dict) else []:
        if isinstance(d, dict) and re.match(r'^\d{4}-\d\d-\d\d$', str(d.get('day', ''))) and cut <= d['day'] <= today:
            days[d['day']] = d
    if today not in days:
        fresh = [g for g in TLE_ARCHIVED if g not in kept and os.path.exists(os.path.join(tle_dir, g + '.txt'))]
        if len(fresh) * 2 >= len(TLE_ARCHIVED):
            texts = []
            for g in TLE_ARCHIVED:
                p = os.path.join(tle_dir, g + '.txt')
                if os.path.exists(p):
                    with open(p, encoding='utf-8', errors='replace') as f:
                        texts.append(f.read())
            txt, n = tle_snapshot(texts)
            data = txt.encode('utf-8')
            with open(os.path.join(hist, today + '.txt'), 'wb') as f:
                f.write(data)
            days[today] = {'day': today, 'at': int(now * 1000), 'n': n, 'bytes': len(data)}
            print(f'tle history {today}: {n} element sets, {len(data)} bytes (new)')
        else:
            print(f'tle history {today}: not made (only {len(fresh)} of {len(TLE_ARCHIVED)} groups fresh); the next build tries again')
    out = []
    for day in sorted(days, reverse=True)[:TLE_HISTORY_DAYS]:
        path = os.path.join(hist, day + '.txt')
        if not os.path.exists(path):
            data = read(day + '.txt')
            if not data or not data.startswith(b'1 '):
                print(f'tle history {day}: missing, dropped'); continue
            with open(path, 'wb') as f:
                f.write(data)
        out.append(days[day])
    index = {'updated': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(now)), 'groups': TLE_ARCHIVED, 'days': out}
    with open(os.path.join(hist, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, indent=1)
    if cache:
        import shutil
        os.makedirs(cache, exist_ok=True)
        for name in os.listdir(cache):
            if name != 'index.json' and name[:-4] not in {d['day'] for d in out}:
                os.remove(os.path.join(cache, name))
        for name in os.listdir(hist):
            shutil.copyfile(os.path.join(hist, name), os.path.join(cache, name))
    print(f'tle history: {len(out)} days, {sum(d.get("bytes", 0) for d in out)} bytes')
    return index


def mirror_socrates(path):
    """Best effort: SOCRATES close approaches (CSV, every conjunction under 5 km in the next 7 days) -> the closest
    upcoming ones as JSON, in the shape src/core/socrates.js parseSocrates() returns (the globe reads this file)."""
    import csv, datetime
    try:
        req = urllib.request.Request(SOCRATES_CSV, headers={'User-Agent': 'open-overwatch site build (github.com/destinjones/open-overwatch)'})
        rows = list(csv.DictReader(io.StringIO(urllib.request.urlopen(req, timeout=120).read().decode('utf-8', 'replace'))))
        now = datetime.datetime.now(datetime.timezone.utc)

        def obj(r, n):
            name = r[f'OBJECT_NAME_{n}'].strip(); status = ''
            if name.endswith(']') and '[' in name:
                name, status = name[:name.rindex('[')].strip(), name[name.rindex('[') + 1:-1]
            return {'id': str(int(r[f'NORAD_CAT_ID_{n}'])), 'name': name, 'status': status, 'dse': float(r.get(f'DSE_{n}') or 0) or None}
        out = []
        for r in rows:
            try:
                t = datetime.datetime.fromisoformat(r['TCA'].strip().replace(' ', 'T')).replace(tzinfo=datetime.timezone.utc)
                if t <= now:
                    continue
                out.append({'a': obj(r, 1), 'b': obj(r, 2), 'tca': int(t.timestamp() * 1000), 'rangeKm': float(r['TCA_RANGE']),
                            'speedKmS': float(r['TCA_RELATIVE_SPEED']), 'maxProb': float(r['MAX_PROB']) if r.get('MAX_PROB') else None})
            except (KeyError, ValueError):
                continue
        out.sort(key=lambda x: (x['rangeKm'], x['tca']))
        with open(path, 'w', encoding='utf-8') as f:
            json.dump({'updated': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'source': 'CelesTrak SOCRATES (' + SOCRATES_CSV + ')',
                       'screened': len(rows), 'rows': out[:SOCRATES_KEEP]}, f, separators=(',', ':'))
        print(f'socrates: {len(rows)} conjunctions, kept {min(len(out), SOCRATES_KEEP)}')
    except Exception as e:
        print(f'socrates: FAILED {e}')
        keep_last(path, 'data/socrates.json', 'socrates')


def mirror_wind(path):
    """Best effort: a wind + temperature snapshot (Open-Meteo, CC BY 4.0, non-commercial) on the 10-degree grid src/globe/wind.js
    uses, as data/wind.json: {source, licence, t, at, u, v, temp} (m/s east, m/s north, deg C; latitudes -80..80 south to north, then longitudes
    -180..170). The browser reads this file first, so visitors never spend Open-Meteo's per-IP quota (612 locations per open)."""
    import math
    try:
        pts = [(la, lo) for la in range(-80, 81, 10) for lo in range(-180, 180, 10)]
        u, v, t, when = [None] * len(pts), [None] * len(pts), [None] * len(pts), ''
        for i in range(0, len(pts), 306):
            part = pts[i:i + 306]
            url = ('https://api.open-meteo.com/v1/forecast?latitude=' + ','.join(str(a) for a, b in part) + '&longitude=' + ','.join(str(b) for a, b in part)
                   + '&current=wind_speed_10m,wind_direction_10m,temperature_2m&wind_speed_unit=ms')
            req = urllib.request.Request(url, headers={'User-Agent': 'open-overwatch site build (github.com/destinjones/open-overwatch)'})
            rows = json.load(urllib.request.urlopen(req, timeout=120))
            if not isinstance(rows, list):
                raise ValueError(str(rows)[:120])
            for j, r in enumerate(rows):
                c = r['current']; d = math.radians(c['wind_direction_10m'])   # the direction the wind blows FROM
                u[i + j] = round(-c['wind_speed_10m'] * math.sin(d), 2); v[i + j] = round(-c['wind_speed_10m'] * math.cos(d), 2)
                t[i + j] = c['temperature_2m']; when = c['time']
            time.sleep(2)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump({'source': 'Open-Meteo.com (https://open-meteo.com), CC BY 4.0, free for non-commercial use',
                       'licence': 'https://creativecommons.org/licenses/by/4.0/',
                       't': int(time.time() * 1000), 'at': when, 'u': u, 'v': v, 'temp': t}, f, separators=(',', ':'))
        print(f'wind: {len(pts)} points at {when}')
    except Exception as e:
        print(f'wind: FAILED {e}')
        keep_last(path, 'data/wind.json', 'wind')


def mirror_news(path, countries_path):
    """Best effort: English-language headlines from news outlets in the ~70 biggest economies (GDELT DOC API, open data), one request
    every 7 s as GDELT asks, as data/news.json: {t, countries: {ISO2: [{title, url, domain, date}]}, kept?: {ISO2: ms}}. The
    globe's country dossier reads this first, so a visitor's click never spends GDELT's one-request-per-few-seconds limit.
    A failed run keeps the live site's copy; a partial one fills the countries that failed from it (`kept`: when those were fetched)."""
    try:
        facts = json.load(open(countries_path, encoding='utf-8'))['countries']
    except Exception as e:
        print(f'news: no country list ({e})'); keep_last(path, 'data/news.json', 'news'); return
    top = sorted((iso for iso, f in facts.items() if f.get('gdp')), key=lambda i: -facts[i]['gdp'])[:70]
    out, fails, started = {}, 0, time.time()
    # A hard budget: this runs inside every site build, and GDELT answers 429 to the build servers at times. One 7 s pause between
    # requests, a 15 s timeout each, no retries, stop after 3 failures in a row or 5 minutes in all (whatever was collected is kept).
    for iso in top:
        if time.time() - started > 300: print('news: out of time, keeping what we have'); break
        name = re.sub(r'[^A-Za-z]', '', facts[iso]['name'])
        url = ('https://api.gdeltproject.org/api/v2/doc/doc?query=' + urllib.parse.quote(f'sourcecountry:{name} sourcelang:english')
               + '&mode=artlist&format=json&maxrecords=10&timespan=1d&sort=hybridrel')
        time.sleep(7)
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'open-overwatch site build (github.com/destinjones/open-overwatch)'})
            txt = urllib.request.urlopen(req, timeout=15).read().decode('utf-8', 'replace')
            d = json.loads(txt) if txt.strip().startswith('{') else None
            if d is None: raise ValueError(txt.strip()[:60])
            got = [{'title': a['title'][:160], 'url': a['url'], 'domain': a.get('domain', ''), 'date': a.get('seendate', '')} for a in d.get('articles', [])
                        if a.get('url', '').startswith(('http://', 'https://'))][:8]
            if got: out[iso] = got   # an empty list would stop the page asking GDELT itself
            fails = 0
        except Exception as e:
            fails += 1; print(f'news {iso}: FAILED {e}')
            if fails >= 3: print('news: three failures in a row, giving up'); break
    print(f'news: {len(out)} countries, {sum(len(v) for v in out.values())} headlines')
    if not out:   # GDELT refused the whole run: the live site's copy stays up (data/news.json is not in git)
        keep_last(path, 'data/news.json', 'news'); return
    now, kept = int(time.time() * 1000), {}
    if len(out) < len(top):   # a partial run: the countries that failed keep the live copy's headlines, up to 3 days old
        try:
            old = json.loads((last_good('data/news.json') or b'{}').decode('utf-8'))
        except ValueError:
            old = {}
        old = old if isinstance(old, dict) else {}
        old_t, old_kept = old.get('t') or 0, old.get('kept') if isinstance(old.get('kept'), dict) else {}
        for iso2, items in (old.get('countries') if isinstance(old.get('countries'), dict) else {}).items():
            at = old_kept.get(iso2) or old_t   # a country carried over before keeps its first time
            if iso2 in top and not out.get(iso2) and isinstance(items, list) and items and isinstance(at, (int, float)) and now - at < 3 * 86400e3:
                out[iso2], kept[iso2] = items, at
        if kept:
            print(f'news: {len(kept)} countries kept from the live site\'s copy')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        doc = {'t': now, 'source': 'GDELT Project (gdeltproject.org)', 'countries': out}
        if kept:
            doc['kept'] = kept   # ISO2 -> ms of the copy those headlines came from
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))


def mirror_flybys(path):
    """Best effort: asteroid and comet close approaches inside ~20 lunar distances over the next 60 days (NASA/JPL CNEOS close-approach
    API, public domain; it sends no CORS headers, hence this copy) -> data/flybys.json: {t, rows: [{des, name, tca, au, minAu, kms, h, km}]}."""
    try:
        url = 'https://ssd-api.jpl.nasa.gov/cad.api?dist-max=0.05&date-min=now&date-max=%2B60&sort=date&fullname=true&diameter=true'
        d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'open-overwatch site build (github.com/destinjones/open-overwatch)'}), timeout=60))
        f = d['fields']; rows = []
        for r in d['data']:
            x = dict(zip(f, r))
            rows.append({'des': x['des'], 'name': (x.get('fullname') or x['des']).strip(), 'tca': round((float(x['jd']) - 2440587.5) * 86400000), 'au': float(x['dist']), 'minAu': float(x['dist_min']),
                         'kms': float(x['v_rel']), 'h': float(x['h']) if x.get('h') else None, 'km': float(x['diameter']) if x.get('diameter') else None})
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as fh:
            json.dump({'t': int(time.time() * 1000), 'source': 'NASA/JPL CNEOS close-approach data', 'rows': rows}, fh, separators=(',', ':'))
        print(f'flybys: {len(rows)} approaches')
    except Exception as e:
        print(f'flybys: FAILED {e}')
        keep_last(path, 'data/flybys.json', 'flybys')


# the parts of a Launch Library 2 launch the globe reads (src/core/launches.js fromLL2 maps them; the build only trims)
LL2_KEEP = {'id': 1, 'name': 1, 'net': 1, 'window_start': 1, 'window_end': 1, 'net_precision': {'abbrev': 1, 'name': 1}, 'status': {'abbrev': 1, 'name': 1},
            'probability': 1, 'webcast_live': 1, 'launch_service_provider': {'name': 1}, 'rocket': {'configuration': {'name': 1, 'full_name': 1}},
            'mission': {'name': 1, 'type': 1, 'description': 1, 'orbit': {'name': 1, 'abbrev': 1}},
            'pad': {'name': 1, 'latitude': 1, 'longitude': 1, 'country': {'alpha_2_code': 1}, 'location': {'name': 1}},
            'vid_urls': [{'url': 1, 'title': 1, 'priority': 1, 'publisher': 1}]}


def _keep(o, spec):
    """Trim o to the keys in spec. Tolerant of odd shapes (a dict where a list was expected...): they become {} / [].
    Lists keep 3 items, highest 'priority' first (webcasts: the official stream must not be the one cut)."""
    if isinstance(spec, dict):
        return {k: _keep(o[k], v) for k, v in spec.items() if o.get(k) is not None} if isinstance(o, dict) else {}
    if isinstance(spec, list):
        items = [x for x in o if isinstance(x, dict)] if isinstance(o, list) else []
        items.sort(key=lambda x: -(x.get('priority') if isinstance(x.get('priority'), (int, float)) else 0))
        return [_keep(x, spec[0]) for x in items[:3]]
    return o if isinstance(o, (str, int, float, bool)) else None


def mirror_launches(path):
    """Best effort: about the next 40 rocket launches (plus the last day's, which every reader filters out) from The Space Devs' Launch Library 2 (free; 15 requests an hour without a key, so
    every visitor asking directly would soon be refused) -> data/launches.json: {t, source, results: [trimmed LL2 launches]}.
    No hide_recent_previous: the list also holds launches of the last 24 hours, so a launch whose imprecise time ("NET
    October", dated on the period's last day) has passed stays until its period ends; the pages' filter (core/launches.js
    upcoming, core/india.js indianLaunches) decides what is still due."""
    try:
        url = 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=40&mode=detailed'
        d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'open-overwatch site build (github.com/destinjones/open-overwatch)'}), timeout=90))
        rows = []
        for r in d.get('results', []):
            k = _keep(r, LL2_KEEP)   # one odd record is dropped or trimmed, never the whole file
            m = k.get('mission') or {}
            if isinstance(m.get('description'), str): m['description'] = m['description'][:600]
            if k.get('pad'): rows.append(k)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as fh:
            json.dump({'t': int(time.time() * 1000), 'source': 'The Space Devs, Launch Library 2 (thespacedevs.com)', 'results': rows}, fh, separators=(',', ':'))
        print(f'launches: {len(rows)} upcoming')
    except Exception as e:
        print(f'launches: FAILED {e}')
        keep_last(path, 'data/launches.json', 'launches')



def mirror_astronauts(path):
    """Best effort: who is in space right now (Launch Library 2 astronauts with in_space=true; the same free API and limits as
    the launches) -> data/astronauts.json: {t, source, results: [trimmed LL2 astronauts]} (src/core/crew.js reads them)."""
    try:
        url = 'https://ll.thespacedevs.com/2.3.0/astronauts/?in_space=true&mode=normal&limit=60'
        d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'open-overwatch site build (github.com/destinjones/open-overwatch)'}), timeout=90))
        keep = {'name': 1, 'type': {'name': 1}, 'agency': {'abbrev': 1, 'name': 1}, 'nationality': [{'alpha_2_code': 1}], 'time_in_space': 1, 'last_flight': 1, 'wiki': 1}
        rows = [k for k in (_keep(r, keep) for r in d.get('results', [])) if k.get('name')]   # odd shapes become {} / [], never an exception
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as fh:
            json.dump({'t': int(time.time() * 1000), 'source': 'The Space Devs, Launch Library 2 (thespacedevs.com)', 'results': rows}, fh, separators=(',', ':'))
        print(f'astronauts: {len(rows)} in space')
    except Exception as e:
        print(f'astronauts: FAILED {e}')
        keep_last(path, 'data/astronauts.json', 'astronauts')

def main():
    os.makedirs(OUT, exist_ok=True)
    n = extract('HEAD', ['.'], OUT, SKIP_ROOT, KEEP_ROOT)
    print(f'root: {n} entries from HEAD')
    print(f'sw.js: build {stamp_worker(OUT)}')
    print(f'sitemap-pages.xml: {date_sitemap(os.path.join(OUT, "sitemap-pages.xml"))} pages dated from git')
    versions = []
    tags = [t for t in git('tag', '-l', 'v*', '--sort=-v:refname').split() if exists(t, 'open-overwatch.html')]
    online = online_tags(tags)
    for tag in tags:
        paths = [p for p in APP_PATHS if exists(tag, p)]
        live, dest = tag in online, os.path.join(OUT, 'v', tag)
        if live:
            n = extract(tag, paths, dest, SKIP_VERSION)
            fix_archived_links(dest)
        else:   # retired: a pointer to the zip wherever an old link may land
            os.makedirs(dest, exist_ok=True)
            for page in ['index.html'] + [p for p in paths if p.endswith('.html')]:
                with open(os.path.join(dest, page), 'w', encoding='utf-8', newline='\n') as f:
                    f.write(retired_page(tag))
        notes = git('tag', '-l', '--format=%(contents)', tag) or git('log', '-1', '--format=%B', tag)
        lines = [l for l in notes.splitlines() if l.strip() and not l.startswith(('-----BEGIN', 'Co-Authored-By'))]
        versions.append({
            'tag': tag,
            'date': git('log', '-1', '--format=%cI', tag + '^{commit}'),
            'title': lines[0] if lines else tag,
            'notes': '\n'.join(lines[1:]),
            'online': live,   # false: no map/globe/solar on the site any more, only the zip
            'map': f'v/{tag}/open-overwatch.html' if live else None,
            'globe': f'v/{tag}/globe.html' if live and 'globe.html' in paths else None,
            'solar': f'v/{tag}/solar.html' if live and 'solar.html' in paths else None,
            'zip': f'{RELEASES}/download/{urllib.parse.quote(tag)}/open-overwatch.zip',
        })
        print(f'{tag}: {n} entries ({", ".join(paths)})' if live else f'{tag}: retired (its release zip)')
    with open(os.path.join(OUT, 'versions.json'), 'w', encoding='utf-8') as f:
        json.dump({'latest': versions[0]['tag'] if versions else None, 'online': len(online), 'keep': ARCHIVE_KEEP, 'releases': RELEASES, 'versions': versions}, f, indent=1)
    print(f'versions.json: {len(versions)} versions, {len(online)} online')
    tles = mirror_tles(os.path.join(OUT, 'data', 'tle'))
    try:
        archive_tles(os.path.join(OUT, 'data', 'tle'), kept=tles['kept'], cache=os.environ.get('OO_TLE_HISTORY') or None)
    except Exception as e:   # never fail the site over the archive
        print(f'tle history: FAILED {e}')
    mirror_socrates(os.path.join(OUT, 'data', 'socrates.json'))
    mirror_wind(os.path.join(OUT, 'data', 'wind.json'))
    mirror_flybys(os.path.join(OUT, 'data', 'flybys.json'))
    mirror_launches(os.path.join(OUT, 'data', 'launches.json'))
    mirror_astronauts(os.path.join(OUT, 'data', 'astronauts.json'))
    mirror_news(os.path.join(OUT, 'data', 'news.json'), os.path.join(OUT, 'data', 'countries.json'))
    size = dir_size(OUT)
    print(f'site: {size / 1e6:.1f} MB of the 1 GB Pages limit' + (' (WARNING: over the budget; lower ARCHIVE_KEEP)' if size > SITE_BUDGET else ''))


if __name__ == '__main__':
    main()
