// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// Satellite element sets (TLEs) for every view: where to get them, how long to keep them, how to read them.
//
// Sources: CelesTrak (gp.php, one download per group per 2 h) and the website's own copy of each group, refreshed every
// 6 h by the site build (.github/build_site.py). On the website the copy is read first, so visitors never hit CelesTrak
// (it firewalls networks that download too often); elsewhere CelesTrak is first and the copy is the fallback.
//
// Catalogue numbers passed 99999 in 2026 and a TLE has five columns for them, so CelesTrak's TLE format leaves the new
// objects out. Its CSV has them: csvToTle() here (and the site build) writes ordinary TLE lines from it, with those numbers in
// "Alpha-5" (100158 -> A0158). Outside the two lines an id is always the plain number: noradOf() turns the columns back.

import { SITE } from './assets.js';
import { stamp, rep } from './liveprov.js';

/** Split one RFC 4180 CSV line (quoted fields may contain commas and doubled quotes). */
export function csvFields(line) {
  const out = []; let f = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(f); f = ''; }
    else f += c;
  }
  out.push(f); return out;
}

export const TLE_MIRROR = SITE + 'data/tle/';
export const CACHE_MS = 2 * 3600e3;
export const celestrakUrl = group => `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=CSV`;
/** CelesTrak's catalogue searched by name (the 2D map's search), in the same format. */
export const celestrakNameUrl = name => `https://celestrak.org/NORAD/elements/gp.php?NAME=${encodeURIComponent(name)}&FORMAT=CSV`;
export const mirrorUrl = group => TLE_MIRROR + encodeURIComponent(group) + '.txt';
export const looksLikeTle = txt => /^1 [\dA-Z ][\d ]{3}\d/m.test(txt);

const ALPHA5 = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // 10..33, for 100000-339999 (I and O are skipped)
/** A TLE line's catalogue number columns as people write the number: 'A0158' -> '100158'; '25544' and '00005' as they are. */
export function noradOf(cols) {
  const s = String(cols).trim(), i = /^[A-Z]\d{4}$/.test(s) ? ALPHA5.indexOf(s[0]) : -1;
  return i < 0 ? s : String(i + 10) + s.slice(1);
}
/** A catalogue number as a TLE's five columns ('00005', 'A0158'), or null past 339999. */
export const alpha5 = n => !(Number.isInteger(n) && n > 0 && n < 340000) ? null : n < 100000 ? String(n).padStart(5, '0') : ALPHA5[Math.floor(n / 10000) - 10] + String(n % 10000).padStart(4, '0');

// x as a TLE's eight-column "assumed decimal" number: 0.00030535 -> ' 30535-3'
function tleExp(x) {
  const [m, e] = Math.abs(x).toExponential(4).split('e'), k = +e + 1;
  return x === 0 || k < -9 ? ' 00000+0' : (x < 0 ? '-' : ' ') + m.replace('.', '') + (k < 0 ? '-' : '+') + Math.abs(k);
}
// the line's 68 columns and its checksum: the digits' sum, a minus counting 1, modulo 10
const tleLine = s => { let n = 0; for (const c of s) n += c === '-' ? 1 : c >= '0' && c <= '9' ? +c : 0; return s + n % 10; };
const OMM_NEED = ['OBJECT_NAME', 'OBJECT_ID', 'EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'NORAD_CAT_ID', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT'];

/** One CSV row (get(column) -> text) as [name, line 1, line 2], or null when it is not a usable element set. */
function ommToTle(get) {
  const num = k => { const v = String(get(k) ?? '').trim(); return v === '' ? NaN : +v; }, fix = (v, w, d) => v.toFixed(d).padStart(w), count = (k, mod, w) => String((Math.trunc(num(k)) || 0) % mod).padStart(w);
  const sat = alpha5(num('NORAD_CAT_ID')), t = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,9}))?Z?$/.exec(String(get('EPOCH') ?? '').trim());
  if (!sat || !t) return null;
  // the day fraction to 1e-8 of a day; the last half millisecond of a day rounds into the next
  let day = Date.UTC(+t[1], +t[2] - 1, +t[3]), frac = Math.round(((+t[4] * 3600 + +t[5] * 60 + +t[6]) * 1e6 + +(t[7] || '0').padEnd(9, '0') / 1e3) / 864);
  if (frac >= 1e8) { day += 864e5; frac -= 1e8; }
  const year = new Date(day).getUTCFullYear(), doy = Math.round((day - Date.UTC(year, 0, 1)) / 864e5) + 1;
  const mm = num('MEAN_MOTION'), ecc = num('ECCENTRICITY'), inc = num('INCLINATION'), dot = num('MEAN_MOTION_DOT'), ddot = num('MEAN_MOTION_DDOT'), bstar = num('BSTAR');
  const angles = ['RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY'].map(num);
  if (!(year >= 1957 && year <= 2056 && mm > 0 && mm < 20 && ecc >= 0 && ecc < 1 && inc >= 0 && inc <= 180 && Math.abs(dot) < 1 && Math.abs(ddot) < 1e9 && Math.abs(bstar) < 1e9 && angles.every(a => Math.abs(a) <= 360))) return null;
  const [raan, argp, ma] = angles.map(a => fix((a + 360) % 360, 8, 4)), o = /^\d\d(\d\d)-(\d{3})([A-Z]{0,3})$/.exec(String(get('OBJECT_ID') ?? '').trim());
  const dot8 = Math.min(99999999, Math.round(Math.abs(dot) * 1e8)), cls = (String(get('CLASSIFICATION_TYPE') ?? '').trim() || 'U')[0];
  return [String(get('OBJECT_NAME') ?? '').replace(/[\r\n]+/g, ' ').trim() || noradOf(sat),
    tleLine(`1 ${sat}${cls} ${(o ? o[1] + o[2] + o[3] : '').padEnd(8)} ${String(year % 100).padStart(2, '0')}${String(doy).padStart(3, '0')}.${String(frac).padStart(8, '0')} ${dot < 0 && dot8 ? '-' : ' '}.${String(dot8).padStart(8, '0')} ${tleExp(ddot)} ${tleExp(bstar)} ${count('EPHEMERIS_TYPE', 10, 1)} ${count('ELEMENT_SET_NO', 1e4, 4)}`),
    tleLine(`2 ${sat} ${fix(inc, 8, 4)} ${raan} ${String(Math.min(9999999, Math.round(ecc * 1e7))).padStart(7, '0')} ${argp} ${ma} ${fix(mm, 11, 8)}${count('REV_AT_EPOCH', 1e5, 5)}`)];
}

/** CelesTrak's CSV (OMM fields) as three-line TLE text; text that is TLEs already comes back as it is. '' when the answer is
 *  neither (an error page), is cut off in its last row, or has more broken rows than one, or 2 % in a long list. A good row whose
 *  number is past 339999 is left out and not held against the rest. The same lines and rules as .github/build_site.py
 *  csv_to_tles. any: keep every good row whatever the others are (a name search, where the list is not stored). */
export function csvToTle(txt, { any = false } = {}) {
  if (looksLikeTle(txt)) return txt;
  const lines = String(txt).replace(/^\ufeff/, '').split(/\r?\n/).filter(l => l.trim()), head = csvFields(lines[0] || '').map(h => h.trim()), col = new Map(head.map((h, i) => [h, i]));
  if (OMM_NEED.some(k => !col.has(k))) return '';
  const out = [], at = col.get('NORAD_CAT_ID') ?? -1; let bad = 0, cut = false;
  for (let i = 1; i < lines.length; i++) {
    const f = csvFields(lines[i]), whole = f.length >= head.length, t = whole ? ommToTle(k => f[col.get(k) ?? -1]) : null;
    if (t) out.push(t[0].padEnd(24) + '\n' + t[1] + '\n' + t[2] + '\n');
    else if (!whole || !(/^\d+$/.test(f[at].trim()) && +f[at] > 339999)) bad++;
    cut = !whole;
  }
  return !any && (cut || bad > Math.max(1, (lines.length - 1) / 50)) ? '' : out.join('');
}

/** Parse 3-line (name + 2 lines) or bare 2-line TLE text. Returns [{ id, name, l1, l2 }] in file order (id: noradOf). */
export function parseTle(txt) {
  const lines = String(txt).split(/\r?\n/).map(s => s.trimEnd()).filter(Boolean), out = [];
  for (let i = 0; i < lines.length; i++) {
    const named = lines[i][0] !== '1' || lines[i + 1]?.[0] !== '2';
    const name = named ? lines[i].trim() : null, l1 = lines[named ? i + 1 : i], l2 = lines[named ? i + 2 : i + 1];
    if (!l1 || !l2 || !l1.startsWith('1 ') || !l2.startsWith('2 ')) continue;
    const id = noradOf(l1.slice(2, 7));
    out.push({ id, name: name || id, l1, l2 });
    i += named ? 2 : 1;
  }
  return out;
}

/** Epoch of a TLE (line 1, columns 19-32: two-digit year + fractional day of year) as a Julian Date. */
export function tleEpochJd(l1) {
  const yy = +l1.slice(18, 20), day = +l1.slice(20, 32), year = yy < 57 ? 2000 + yy : 1900 + yy;
  return Date.UTC(year, 0, 1) / 86400000 + 2440587.5 + day - 1;
}

/**
 * A TLE source with a cache. Dependencies are passed in so each page keeps its own storage and network helper:
 *   fetchText(url, { timeout }) -> Promise<string>   (throws Error('HTTP 403') etc. on failure)
 *   cache: { get(key) -> {t, txt} | null, set(key, value) -> boolean }   (sync or async)
 *   onSite: true when running on the published website
 * load(group) resolves to { txt, source: 'cache' | 'celestrak' | 'mirror' | 'stale cache', ageMs } or throws. An error with
 * `calm: true` means every source answered 404: nobody has that group right now, which is not an outage.
 */
export function createTleSource({ fetchText, cache, onSite = false, now = () => Date.now() }) {
  let celestrakDown = false;   // after one network failure, stop waiting on CelesTrak for the other groups
  const fromCelestrak = async group => {
    if (celestrakDown) throw new Error('CelesTrak unreachable');
    try { return await fetchText(celestrakUrl(group), { timeout: 25000 }); }
    catch (e) { if (!/^HTTP/.test(e.message)) celestrakDown = true; throw e; }
  };
  const fromMirror = group => fetchText(mirrorUrl(group), { timeout: 30000 });
  /** @type {[string, (group: string) => Promise<string>][]} */
  const order = onSite ? [['mirror', fromMirror], ['celestrak', fromCelestrak]] : [['celestrak', fromCelestrak], ['mirror', fromMirror]];

  async function load(group) {
    const key = 'tle.' + group, cached = await cache.get(key);
    if (cached && now() - cached.t < CACHE_MS) return { txt: cached.txt, source: 'cache', ageMs: now() - cached.t };
    let firstError = null, notFound = 0;
    for (const [source, get] of order) {
      try {
        const txt = csvToTle(await get(group));   // the site's copy is TLEs already
        if (!looksLikeTle(txt)) throw new Error('unexpected response');
        await cache.set(key, { t: now(), txt });
        return { txt, source, ageMs: 0 };
      } catch (e) { firstError = firstError || e; if (/^HTTP 404/.test(e.message)) notFound++; }
    }
    if (cached) return { txt: cached.txt, source: 'stale cache', ageMs: now() - cached.t }; // orbits stay usable for days
    if (notFound === order.length) throw Object.assign(new Error(`${group}: no element sets on CelesTrak or this website right now; it is retried with the next refresh`), { calm: true });
    throw firstError.message.includes('403')
      ? new Error(`${group}: CelesTrak allows one download per group every 2 h; it will appear after their next update`)
      : new Error(`${group}: ${firstError.message}`);
  }
  return { load, get celestrakDown() { return celestrakDown; } };
}

/** A TLE's epoch as Unix ms. */
export const tleEpochMs = l1 => (tleEpochJd(l1) - 2440587.5) * 864e5;
/** Stamp a satellite with its provenance: CelesTrak's element set at its epoch (the data time), a copy unless it came
 *  straight from CelesTrak (source: createTleSource's 'cache' | 'celestrak' | 'mirror' | 'stale cache'; 'archive' for time travel). */
export const stampTle = (o, l1, source = 'celestrak') => stamp(o, 'satellites', [rep('celestrak', { dataAt: l1 && /^1 /.test(l1) ? tleEpochMs(l1) : null, cached: source !== 'celestrak' })]);
