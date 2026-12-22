// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// The shared TLE source: parsing, epochs, source order, caching and failure handling (with fake network/storage).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { alpha5, csvToTle, noradOf, parseTle, tleEpochJd, createTleSource, celestrakUrl, mirrorUrl, CACHE_MS } from '../src/core/tle.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const ctx = vm.createContext({}); vm.runInContext(readFileSync(join(root, 'src/vendor/satellite.min.js'), 'utf8'), ctx);
const { satellite } = ctx, VmDate = vm.runInContext('Date', ctx);   // the globe worker's copy (no npm install needed), with dates of its own realm
const TXT = readFileSync(new URL('fixtures/stations.tle', import.meta.url), 'utf8').replace(/\n/g, '\r\n'); // CelesTrak sends CRLF

test('parseTle: named and bare entries, CRLF, trailing spaces', () => {
  const t = parseTle(TXT);
  assert.deepEqual(t.map(s => [s.id, s.name]), [['25544', 'ISS (ZARYA)'], ['48274', 'CSS (TIANHE)'], ['66052', '66052']]);
  assert.ok(t[0].l1.startsWith('1 25544') && t[0].l2.startsWith('2 25544'));
  assert.deepEqual(parseTle('garbage\nmore garbage\n'), []);
});

test('tleEpochJd: day-of-year epochs', () => {
  assert.ok(Math.abs(tleEpochJd(parseTle(TXT)[0].l1) - (Date.UTC(2026, 0, 1) / 86400000 + 2440587.5 + 273.49758378)) < 1e-9);
  assert.equal(new Date((tleEpochJd('1 00005U 58002B   00001.00000000') - 2440587.5) * 86400000).toISOString(), '2000-01-01T00:00:00.000Z');
});

function rig({ onSite = false, responses = {}, cached = null, t = 1e12 } = {}) {
  const calls = [], store = new Map(cached ? [['tle.stations', cached]] : []);
  const fetchText = async url => { calls.push(url); const r = responses[url]; if (r instanceof Error) throw r; if (r == null) throw new Error('HTTP 404'); return r; };
  const src = createTleSource({ fetchText, onSite, now: () => t, cache: { get: k => store.get(k) || null, set: (k, v) => (store.set(k, v), true) } });
  return { src, calls, store };
}

test('source order: CelesTrak first off-site, the site copy first on the website', async () => {
  const a = rig({ responses: { [celestrakUrl('stations')]: TXT } });
  assert.equal((await a.src.load('stations')).source, 'celestrak');
  assert.deepEqual(a.calls, [celestrakUrl('stations')]);
  const b = rig({ onSite: true, responses: { [mirrorUrl('stations')]: TXT } });
  assert.equal((await b.src.load('stations')).source, 'mirror');
  assert.deepEqual(b.calls, [mirrorUrl('stations')]);
});

test('a network failure marks CelesTrak down: later groups skip straight to the copy', async () => {
  const r = rig({ responses: { [celestrakUrl('stations')]: new TypeError('Failed to fetch'), [mirrorUrl('stations')]: TXT, [mirrorUrl('visual')]: TXT } });
  assert.equal((await r.src.load('stations')).source, 'mirror');
  assert.ok(r.src.celestrakDown);
  await r.src.load('visual');
  assert.deepEqual(r.calls, [celestrakUrl('stations'), mirrorUrl('stations'), mirrorUrl('visual')]);
});

test('cache: fresh copies skip the network; stale ones are the last resort', async () => {
  const fresh = rig({ cached: { t: 1e12 - 1000, txt: TXT } });
  assert.equal((await fresh.src.load('stations')).source, 'cache');
  assert.equal(fresh.calls.length, 0);
  const stale = rig({ cached: { t: 1e12 - CACHE_MS - 1, txt: TXT } });
  const res = await stale.src.load('stations');
  assert.equal(res.source, 'stale cache'); assert.equal(stale.calls.length, 2);
});

test('a group nobody has (404 everywhere) is a calm error, not an outage', async () => {
  const err = await rig().src.load('stations').catch(e => e);
  assert.equal(err.calm, true); assert.match(err.message, /no element sets/);
});

test('failures: CelesTrak 403 gets a plain explanation; HTML instead of TLEs is rejected', async () => {
  await assert.rejects(rig({ responses: { [celestrakUrl('stations')]: new Error('HTTP 403') } }).src.load('stations'), /once|one download per group/);
  const html = rig({ responses: { [celestrakUrl('stations')]: '<html>blocked</html>' } });
  await assert.rejects(html.src.load('stations'), /unexpected response/);
});

// ---- CelesTrak's CSV -> TLE lines, in the browser (src/core/tle.js) and in the site build (.github/build_site.py) ----------
// The fixture is this website's own copy of CelesTrak's groups on 2026-12-22 (54 real sets: the stations, rising and falling
// orbits, eccentric ones, GEO, debris and the 24 Starlinks of launch 2026-159). ommCsv() turns it into CelesTrak's CSV fields,
// so both writers have to give the very lines back.
const REAL = readFileSync(new URL('fixtures/tle_2026-12-22.tle', import.meta.url), 'utf8');
const HEAD = 'OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT';
const assumed = f => String(Number(`${f[0].trim()}.${f.slice(1, 6)}e${f.slice(6, 8)}`));
const century = yy => (+yy < 57 ? 2000 : 1900) + +yy;
function ommCsv(tles, renumber = id => id) {
  const row = ({ id, name, l1, l2 }) => {
    const us = Math.round(+('0' + l1.slice(23, 32)) * 864e8), at = Date.UTC(century(l1.slice(18, 20)), 0, +l1.slice(20, 23)) + Math.floor(us / 1e3);
    const epoch = new Date(at).toISOString().slice(0, 23) + String(us % 1000).padStart(3, '0'), intl = l1.slice(9, 17).trim();
    return [/[",]/.test(name) ? `"${name.replace(/"/g, '""')}"` : name, intl && `${century(intl.slice(0, 2))}-${intl.slice(2)}`, epoch, l2.slice(52, 63).trim(), '.' + l2.slice(26, 33), l2.slice(8, 16).trim(), l2.slice(17, 25).trim(),
      l2.slice(34, 42).trim(), l2.slice(43, 51).trim(), l1[62], l1[7], renumber(+id), l1.slice(64, 68).trim(), l2.slice(63, 68).trim(), assumed(l1.slice(53, 61)), l1.slice(33, 43).trim(), assumed(l1.slice(44, 52))].join(',');
  };
  return [HEAD, ...tles.map(row)].join('\r\n') + '\r\n';
}
const lines = txt => txt.split('\n').map(l => l.trimEnd()).filter(Boolean);
const checksum = l => [...l.slice(0, 68)].reduce((n, c) => n + (c === '-' ? 1 : /\d/.test(c) ? +c : 0), 0) % 10;
const at = (rec, ms) => satellite.propagate(rec, new VmDate(ms)).position;

test('csvToTle: real element sets come back column for column, and a TLE answer passes through', () => {
  const tles = parseTle(REAL);
  assert.equal(tles.length, 54);
  assert.deepEqual(lines(csvToTle(ommCsv(tles))), lines(REAL));
  assert.equal(csvToTle(TXT), TXT);
});

test('csvToTle: a six-digit number becomes Alpha-5, flies the same orbit to the metre, and reads back as the plain number', () => {
  const tles = parseTle(REAL), txt = csvToTle(ommCsv(tles, id => id + 40000)), out = parseTle(txt);
  assert.equal(out.length, tles.length);
  let six = 0;
  tles.forEach((t, i) => {
    const o = out[i], ms = (tleEpochJd(t.l1) - 2440587.5) * 864e5;
    assert.equal(o.id, String(+t.id + 40000).padStart(5, '0')); assert.equal(o.name, t.name);
    for (const l of [o.l1, o.l2]) { assert.equal(l.length, 69); assert.equal(+l[68], checksum(l), l); }
    if (+o.id > 99999) { six++; assert.match(o.l1, /^1 [A-HJ-NP-Z]\d{4}U /); }
    for (const h of [0, 6, 48]) {
      const a = at(satellite.twoline2satrec(t.l1, t.l2), ms + h * 36e5), b = at(satellite.twoline2satrec(o.l1, o.l2), ms + h * 36e5);
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.001, `${t.name} after ${h} h`);
    }
  });
  assert.ok(six > 25, `${six} past 99999`);
});

test('Alpha-5: the published pairs, I and O skipped, nothing past 339999', () => {
  for (const [n, a] of [[5, '00005'], [99999, '99999'], [100000, 'A0000'], [100158, 'A0158'], [179999, 'H9999'], [180000, 'J0000'], [230000, 'P0000'], [339999, 'Z9999']]) { assert.equal(alpha5(n), a); assert.equal(+noradOf(a), n); }
  assert.equal(alpha5(340000), null); assert.equal(alpha5(0), null); assert.equal(noradOf('00005'), '00005');
});

test('csvToTle: an error page, a missing column or a half-broken answer is nothing; one bad row is only left out', () => {
  const csv = ommCsv(parseTle(REAL)), rows = csv.split('\r\n');
  assert.equal(csvToTle('<html>Service unavailable</html>'), ''); assert.equal(csvToTle(''), ''); assert.equal(csvToTle(HEAD), '');
  assert.equal(csvToTle(csv.replace('MEAN_MOTION,', 'X,')), '');
  assert.equal(csvToTle([...rows.slice(0, 20), 'a,b', 'c', 'd,,,,'].join('\n')), '');
  const some = (n, ...bad) => [rows[0], ...bad, ...rows.slice(1, n + 1)].join('\n'), n = (...a) => parseTle(csvToTle(...a)).length;
  assert.equal(n(some(10, 'broken,2026-0')), 10, 'one broken row does not lose a short list'); assert.equal(n(some(54, 'broken,2026-0')), 54);
  assert.equal(n(some(10, 'broken,2026-0', 'broken too')), 0); assert.equal(n(some(10, 'broken,2026-0', 'broken too'), { any: true }), 10, 'a name search keeps what is good');
  assert.equal(csvToTle(some(1, 'x,y', 'z')), ''); assert.equal(csvToTle([...rows.slice(0, 11), rows[11].slice(0, 60)].join('\n')), '', 'cut off part way');
  const big = parseTle(REAL).slice(0, 13).map((t, i) => i < 3 ? { ...t, id: '79950012' + i } : t);
  assert.equal(n(ommCsv(big)), 10, 'numbers past 339999 are left out, however many');
});

test('csvToTle: the last half millisecond of a year is the next one', () => {
  const [t] = parseTle(REAL), csv = ommCsv([t]).replace(/,2026-\d\d-\d\dT[\d:.]+,/, ',2026-12-31T23:59:59.999999,');
  assert.equal(parseTle(csvToTle(csv))[0].l1.slice(18, 32), '27001.00000000');
});

test('source: CelesTrak is asked for CSV, and the answer is kept as TLE lines', async () => {
  assert.match(celestrakUrl('stations'), /GROUP=stations&FORMAT=CSV$/);
  const r = rig({ responses: { [celestrakUrl('stations')]: ommCsv(parseTle(REAL), id => id + 100000) } }), res = await r.src.load('stations');
  assert.equal(parseTle(res.txt)[0].id, '125544'); assert.equal(r.store.get('tle.stations').txt, res.txt); assert.equal(r.calls.length, 1);
});

const py = ['python3', 'python'].find(p => spawnSync(p, ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)']).status === 0);
test('site build: mirror_tles writes the same lines from CSV, once per group, and never an empty or broken file', { skip: !py && 'no Python here' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'oo-tles-'));
  try {
    const tles = parseTle(REAL), many = [0, 1, 2].flatMap(k => tles.map(t => ({ ...t, id: String(+t.id + k * 100000) })));   // 162 sets, two thirds past 99999
    const csv = ommCsv(many), five = REAL + '';
    writeFileSync(join(dir, 'csv.csv'), csv); writeFileSync(join(dir, 'five.tle'), five.replace(/\n/g, '\r\n')); writeFileSync(join(dir, 'six.tle'), csvToTle(csv));
    const script = `
import sys, os, json, io, contextlib, urllib.error, importlib.util
spec = importlib.util.spec_from_file_location('b', ${JSON.stringify(join(root, '.github/build_site.py'))}); b = importlib.util.module_from_spec(spec); spec.loader.exec_module(b)
d = sys.argv[1]; rd = lambda n: open(os.path.join(d, n), encoding='utf-8', newline='').read()
def tles(rows):
    with contextlib.redirect_stdout(io.StringIO()):
        try: return b.csv_to_tles('\\r\\n'.join(rows))
        except ValueError as e: return ['', 0, str(e)]
CSV, FIVE, SIX = rd('csv.csv'), rd('five.tle'), rd('six.tle')
b.TLE_GROUPS = ['stations', 'geo', 'active', 'visual', 'weather']
SHORT = '\\n'.join(CSV.split('\\r\\n')[:60])
def run(name, csv, tle, live=True):
    asked = []
    def fetch(url):
        asked.append(url.split('GROUP=')[1])
        r = csv if url.endswith('CSV') else tle
        if isinstance(r, Exception): raise r
        return r
    def last(rel):
        if not live: return None
        return json.dumps({'groups': {g: 162 for g in b.TLE_GROUPS}}).encode() if rel.endswith('index.json') else SIX.encode()
    dest = os.path.join(d, name)
    with contextlib.redirect_stdout(io.StringIO()) as log:
        ix = b.mirror_tles(dest, fetch=fetch, last=last, pause=0, now=1797949000)
    files = {f: rd(os.path.join(name, f)) for f in sorted(os.listdir(dest)) if f.endswith('.txt')}
    return {'asked': asked, 'kept': ix['kept'], 'groups': ix['groups'], 'files': sorted(files), 'first': files.get('stations.txt'), 'log': log.getvalue()}
no = urllib.error.HTTPError('u', 403, 'Forbidden', {}, None)
out = {'good': run('good', CSV, None), 'refused': run('refused', no, FIVE), 'html': run('html', '<html>', '<html>'), 'short': run('short', SHORT, FIVE[:2000]),
  'slow': run('slow', TimeoutError('timed out'), FIVE), 'none': run('none', '', '', live=False), 'six': SIX}
R = CSV.split('\\r\\n')[:11]
id = R[1].split(',')
k = R[0].split(',').index('NORAD_CAT_ID'); id[k] = '799500123'
out['few'] = [tles(R + [','.join(id)] * 3), tles(R[:5] + ['x,y'] + R[5:]), tles(R[:5] + ['x,y', 'z'] + R[5:]), tles(R + [R[1][:60]]), tles(R[:1] + [','.join(id)])]
print(json.dumps(out))
`;
    const r = spawnSync(py, ['-c', script, dir], { encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    assert.equal(r.status, 0, r.stderr);
    const o = JSON.parse(r.stdout.trim().split('\n').pop()), groups = ['stations', 'geo', 'active', 'visual', 'weather'], all = groups.map(g => g + '.txt').sort();
    // the normal case: one request a group, and the browser's writer agrees to the byte
    assert.deepEqual(o.good.asked, groups.map(g => g + '&FORMAT=CSV')); assert.deepEqual(o.good.kept, []); assert.deepEqual(o.good.files, all);
    assert.deepEqual(o.few.map(f => f[1]), [10, 10, 0, 0, 0], 'few rows: too-high numbers, one broken, two broken, cut off, nothing writable');
    assert.equal(o.good.first, o.six); assert.equal(o.good.groups.stations, 162);
    // CSV refused: the TLE format as before, plus the numbers from 100000 up from the copy online; no more CSV after three refusals
    assert.deepEqual(o.refused.kept, []); assert.equal(o.refused.groups.stations, 162, o.refused.log);
    assert.deepEqual(new Set(parseTle(o.refused.first).map(t => t.id)), new Set(parseTle(o.six).map(t => t.id)));
    assert.equal(o.refused.asked.filter(u => u.endsWith('CSV')).length, 3); assert.equal(o.refused.asked.length, 8);
    // error pages and cut-off answers: the copy online stays, whole
    for (const k of ['html', 'short', 'slow']) { assert.deepEqual(o[k].kept, groups, k); assert.equal(o[k].first, o.six, k); assert.deepEqual(o[k].files, all, k); }
    assert.equal(o.slow.asked.length, 1, 'after one timeout nothing else is asked');
    assert.deepEqual(o.none.files, [], 'nothing to keep: the file is missing, not empty');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
