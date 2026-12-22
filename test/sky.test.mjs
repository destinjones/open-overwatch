// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// Tonight's sky (src/core/sky.js), calendar alerts (src/core/ics.js) and flight queries (src/core/flight.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gmst, bodyRaDec, altAz, sunAlt, subsolar, moonPhase, darkWindow, planetsTonight, auroraAt, describePass, starlinkTrains } from '../src/core/sky.js';
import { makeIcs } from '../src/core/ics.js';
import { parseFlightQuery, matchesFlight, normCallsign } from '../src/core/flight.js';
import { jdFromMs } from '../src/core/time.js';
import { parseTle } from '../src/core/tle.js';

const ms = iso => Date.parse(iso);

test('sky: sidereal time and the Sun', () => {
  assert.ok(Math.abs(gmst(2451545.0) - 280.46061837) < 1e-6);
  // equinox 2024-03-20 03:06 UTC: the Sun at RA ~0, Dec ~0
  const s = bodyRaDec('sun', jdFromMs(ms('2024-03-20T03:06:00Z')));
  assert.ok(Math.min(s.ra, 360 - s.ra) < 0.6 && Math.abs(s.dec) < 0.3, JSON.stringify(s));
  // midsummer noon in Greenwich: the Sun due south, 90 - 51.48 + 23.44 = ~62 deg up
  const t = ms('2024-06-20T12:02:00Z'), a = altAz(bodyRaDec('sun', jdFromMs(t)), 51.48, 0, jdFromMs(t));
  assert.ok(Math.abs(a.alt - 61.96) < 0.6 && Math.abs(a.az - 180) < 2, JSON.stringify(a));
  assert.ok(sunAlt(51.48, 0, ms('2024-06-21T00:00:00Z')) < -10);
  // the subsolar point of date: at 12:00 UTC on 2026-06-21 the Sun is ~1.8 min (the equation of time) short of Greenwich
  const ss = subsolar(ms('2026-06-21T12:00:00Z'));
  assert.ok(Math.abs(ss.lon - 0.44) < 0.1 && Math.abs(ss.lat - 23.44) < 0.02, JSON.stringify(ss));
});

test('sky: Moon phases (2024-04-08 eclipse = new, 2024-04-23 = full, 2024-04-15 = first quarter)', () => {
  assert.equal(moonPhase(ms('2024-04-08T18:00:00Z')).name, 'New Moon');
  assert.equal(moonPhase(ms('2024-04-23T23:49:00Z')).name, 'Full Moon');
  const q = moonPhase(ms('2024-04-15T19:13:00Z')); assert.equal(q.name, 'First quarter'); assert.ok(q.waxing);
});

test('sky: dark windows and planets', () => {
  const w = darkWindow(51.48, 0, ms('2024-12-01T12:00:00Z'));
  assert.ok(w && w.end - w.start > 13 * 3600e3, 'a long December night in London');
  assert.equal(darkWindow(78.2, 15.6, ms('2024-06-21T00:00:00Z')), null);   // Svalbard midsummer
  // 2025-01-20: Venus bright in the SW after dusk, Jupiter high most of the night, Mars at opposition all night
  const p = Object.fromEntries(planetsTonight(51.48, 0, ms('2025-01-20T12:00:00Z')).map(x => [x.key, x]));
  assert.ok(p.venus.up && /after dusk/.test(p.venus.text) && ['SW', 'WSW', 'SSW'].includes(p.venus.text.match(/in the (\w+)/)[1]), p.venus.text);
  assert.ok(p.jupiter.up && p.jupiter.alt > 45, p.jupiter.text);
  assert.ok(p.mars.up && p.mars.to - p.mars.from > 10 * 3600e3, p.mars.text);
});

test('sky: aurora chance from an OVATION grid', () => {
  const grid = []; for (let lon = 0; lon < 360; lon++) for (let lat = -90; lat <= 90; lat++) grid.push([lon, lat, lat >= 64 && lat <= 70 ? 40 : 0]);
  assert.equal(auroraAt(grid, 67, 20).level, 3);                        // under the oval
  const near = auroraAt(grid, 58, 20); assert.equal(near.level, 2); assert.match(near.text, /northern horizon/);
  assert.equal(auroraAt(grid, 45, 20).level, 0);
  assert.equal(auroraAt(grid, -60, 20).level, 0);                       // nothing in the south
  assert.equal(auroraAt(grid, 67, -20).overhead, 40);                    // west longitudes wrap to 340
});

test('sky: a pass as a sentence, and Starlink trains', () => {
  const s = describePass('ISS', { rise: ms('2026-10-05T19:42:00Z'), set: ms('2026-10-05T19:48:00Z'), maxEl: 64, azRise: 300, azSet: 130, visible: true });
  assert.equal(s, 'ISS at 19:42 UTC: look WNW, it climbs nearly overhead (64°) and sets in the SE · 6 min · bright, easy to see');
  const tle = (name, launch, n) => ({ name, l1: `1 99999U ${launch}A   26278.50000000 .00000000  00000-0  00000-0 0  9990`, l2: `2 99999  53.0000 100.0000 0001000  90.0000 270.0000 ${n.toFixed(8)}    10` });
  const list = [...Array(6)].map(() => tle('STARLINK-1', '26101', 15.9)).concat([...Array(6)].map(() => tle('STARLINK-2', '25050', 15.06)), [...Array(3)].map(() => tle('STARLINK-3', '26110', 15.8)));
  const t = starlinkTrains(list);
  assert.equal(t.length, 1); assert.equal(t[0].launch, '2026-101'); assert.equal(t[0].count, 6);
});

test('sky: working Starlinks spread round their orbit are no "train", however low they fly', () => {
  // the 24 of launch 2026-159 on 2026-12-22 (15.33-15.34 revs/day, about 15 degrees apart), from this site's own copy of CelesTrak
  const real = parseTle(readFileSync(new URL('fixtures/tle_2026-12-22.tle', import.meta.url), 'utf8')).filter(t => t.l1.slice(9, 14) === '26159');
  assert.equal(real.length, 24); assert.ok(real.every(t => +t.l2.slice(52, 63) > 15.3));
  assert.deepEqual(starlinkTrains(real), []);
  // a bunch that runs through 0 degrees, with epochs hours apart, two stragglers left out of the count
  const mm = 15.7, sat = (u, h, i) => ({ id: String(i), name: 'STARLINK-' + i, l1: `1 99999U 26170A   26356.${String(Math.round(h / 24 * 1e8)).padStart(8, '0')} .00000000  00000-0  00000-0 0  9990`,
    l2: `2 99999  53.0000 100.0000 0001000  90.0000 ${((((u - 90 + h / 24 * mm * 360) % 360) + 360) % 360).toFixed(4).padStart(8)} ${mm.toFixed(8)}    10` });
  const bunch = [350, 354, 358, 2, 6, 10, 14, 120, 200].map((u, i) => sat(u, i * 2, i)), [t] = starlinkTrains(bunch);
  assert.equal(t.launch, '2026-170'); assert.equal(t.count, 7); assert.equal(t.sat.name, 'STARLINK-3', 'the middle of the bunch');
  assert.deepEqual(starlinkTrains(bunch.slice(5)), [], 'two of four is no train');
});

test('ics: a calendar event with a 10-minute reminder', () => {
  const s = makeIcs([{ uid: 'iss-1@oo', start: ms('2026-10-05T19:42:00Z'), end: ms('2026-10-05T19:48:00Z'), title: 'ISS pass, look WNW', details: 'Climbs to 64°; sets SE, bright', alarmMin: 10 }], { now: 0 });
  assert.match(s, /^BEGIN:VCALENDAR\r\n/); assert.match(s, /\r\nEND:VCALENDAR\r\n$/);
  assert.match(s, /DTSTART:20261005T194200Z\r\n/); assert.match(s, /TRIGGER:-PT10M\r\n/);
  assert.match(s, /DESCRIPTION:Climbs to 64°\\; sets SE\\, bright/);
  const long = makeIcs([{ uid: 'x', start: 0, title: 'A'.repeat(200) }]);
  assert.ok(long.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75));
});

test('flight: ticket numbers, callsigns, hex and registrations', () => {
  assert.deepEqual(parseFlightQuery('BA 123').callsigns, ['BAW123', 'BA123']);
  assert.deepEqual(parseFlightQuery('baw0123').callsigns, ['BAW123']);
  assert.deepEqual(parseFlightQuery('U2 8123').callsigns, ['EZY8123', 'U28123']);
  assert.equal(parseFlightQuery('3c6444').hex, '3c6444');
  assert.equal(parseFlightQuery('G-EUPT').reg, 'G-EUPT');
  assert.equal(parseFlightQuery('N123AB').reg, 'N123AB');
  assert.equal(parseFlightQuery(''), null); assert.equal(parseFlightQuery('<script>alert(1)</script>'), null);
  assert.equal(normCallsign('BAW0123 '), 'BAW123');
  const q = parseFlightQuery('BA123');
  assert.ok(matchesFlight({ flight: 'BAW123  ' }, q)); assert.ok(!matchesFlight({ flight: 'BAW1234' }, q));
  assert.ok(matchesFlight({ hex: '3C6444' }, parseFlightQuery('3c6444')));
});

test('meteors: each year\'s peak from the IMO solar longitude, and the best time falls in the night "nights" names', async () => {
  const { showersFor } = await import('../src/core/meteors.js');
  // the maxima printed in the International Meteor Organization's 2027 Meteor Shower Calendar (UT). Left out: the Eta Aquariids
  // (the calendar's hour and its longitude are 6 h apart) and the two given to the day or the whole degree
  for (const [name, at, from] of [['Quadrantids', '2027-01-04T03:25Z', '2026-12-22'], ['Lyrids', '2027-04-23T01:40Z', '2027-04-10'], ['Perseids', '2027-08-13T08:00Z', '2027-08-01'], ['Draconids', '2027-10-09T07:00Z', '2027-10-01'],
    ['Leonids', '2027-11-18T06:00Z', '2027-11-01'], ['Geminids', '2027-12-14T20:00Z', '2027-12-01'], ['Ursids', '2027-12-23T04:00Z', '2027-12-10']]) {
    const s = showersFor(51.48, 0, Date.parse(from + 'T18:00Z')).find(x => x.name === name);
    assert.ok(Math.abs(s.peakMs - Date.parse(at)) < 30 * 60e3, `${name}: ${new Date(s.peakMs).toISOString()}, IMO ${at}`);
  }
  const DAY = 86400e3;
  for (const [lat, lon] of [[51.48, 0], [40.7, -74], [34, -118], [19, 72.8], [35.7, 139.7], [-33.9, 151.2]]) for (const day of ['2026-12-22T18:00Z', '2026-12-27T09:00Z', '2027-08-01T03:00Z', '2027-12-01T12:00Z']) {
    const t = Date.parse(day);
    for (const s of showersFor(lat, lon, t)) if (s.bestMs) {
      const night = x => Math.floor((x + lon * 240e3 - DAY / 2) / DAY), dark = darkWindow(lat, lon, t), now = night(dark.start);
      assert.equal(night(s.peakMs) - now, s.nights, s.text);
      assert.ok(Math.abs(s.peakMs - s.peakNoon - DAY / 2) <= DAY / 2, s.name);
      assert.equal(night(s.bestMs) - now, s.active ? 0 : s.nights, `${lat},${lon} ${day}: ${s.text}`);
      if (s.active && s.nights && s.radiantAlt >= 10) assert.match(s.text, /best tonight around/);
      const peak = showersFor(lat, lon, s.peakNoon).find(x => x.name === s.name);   // what the card's Calendar button asks
      assert.equal(peak.nights, 0); assert.equal(night(peak.bestMs), night(s.peakMs));
    }
  }
  assert.match(showersFor(51.48, 0, Date.parse('2026-12-22T18:00Z')).find(s => s.name === 'Quadrantids').text, /peaks in 13 nights|peaks in 12 nights/);
});

test('meteors: after the peak night the text never promises one still to come (the peak instant can be later that morning)', async () => {
  const { showersFor } = await import('../src/core/meteors.js');
  const q = showersFor(19, 72.8, Date.parse('2027-01-04T02:00Z')).find(s => s.name === 'Quadrantids');
  assert.ok(q.days > 0 && q.nights === -1); assert.match(q.text, /peaked last night .* tonight, fading/);
  for (let t = Date.parse('2026-12-22T00:00Z'); t < Date.parse('2027-12-31T00:00Z'); t += 9 * 36e5) for (const lon of [-157.9, -74, 0, 72.8, 151.2])
    for (const s of showersFor(28, lon, t)) { assert.doesNotMatch(s.text, /peaked .*on the peak night/); assert.doesNotMatch(s.text, /peaks (in|tomorrow).*fading/); }
});

test('meteors: the Perseids from London in August, the Geminids over New Year, nothing in early June', async () => {
  const { showersFor, activeShowers } = await import('../src/core/meteors.js');
  const per = showersFor(51.48, 0, Date.parse('2026-08-09T12:00:00Z')).find(s => s.name === 'Perseids');
  assert.ok(per && per.active && Math.floor(per.days) === 3, JSON.stringify(per));
  assert.ok(per.radiantAlt > 50 && per.rate > 5 && per.ratePeak > per.rate && per.ratePeak < 100, per.text);
  assert.match(per.text, /peaks in 3 nights/); assert.equal(per.nights, 3);
  assert.ok(activeShowers(Date.parse('2027-01-02T00:00:00Z')).some(s => s.name === 'Quadrantids'));      // wraps past New Year
  assert.equal(showersFor(51.48, 0, Date.parse('2026-06-05T12:00:00Z'), { ahead: 10 }).length, 0);
  const south = showersFor(-33.9, 151.2, Date.parse('2026-12-13T08:00:00Z')).find(s => s.name === 'Ursids');   // Sydney: the Ursid radiant never rises
  assert.ok(south && /below the horizon/.test(south.text), south && south.text);
});

test('explain: a friendly sentence for any satellite', async () => {
  const { explainSat } = await import('../src/core/explain.js');
  assert.match(explainSat({ name: 'ISS (ZARYA)' }), /International Space Station/);
  assert.match(explainSat({ name: 'STARLINK-1007' }), /Starlink/);
  assert.match(explainSat({ name: 'SL-16 R/B' }), /rocket stage/);
  assert.match(explainSat({ name: 'INTELSAT 901', layer: 'geo' }, { alt: 35790 }), /geostationary/);
  assert.match(explainSat({ name: 'OBJECT A', layer: 'active' }, { alt: 520, period: 95 }), /520 km up/);
});

test('launches: Launch Library 2 records, countdowns and fuzzy dates', async () => {
  const { fromLL2, countdown, when, upcoming } = await import('../src/core/launches.js');
  const { readFileSync } = await import('node:fs');
  const raw = JSON.parse(readFileSync(new URL('./fixtures/ll2_launch.json', import.meta.url), 'utf8')).results[0];
  const l = fromLL2(raw);
  assert.equal(l.rocket, 'Falcon 9 Block 5'); assert.equal(l.provider, 'SpaceX'); assert.ok(Math.abs(l.lat - 34.632) < 1e-6 && Math.abs(l.lon + 120.611) < 1e-6);
  assert.ok(Number.isFinite(l.net)); assert.match(l.place, /Vandenberg/); assert.ok(l.webcasts.every(v => v.url.startsWith('https://')));
  assert.equal(fromLL2({ ...raw, pad: { latitude: 'x', longitude: 2 } }), null);
  assert.deepEqual(fromLL2({ ...raw, vid_urls: [{ url: 'javascript:alert(1)' }, { url: 'https://x.example/"onload=1' }] }).webcasts, []);   // only plain https links
  assert.equal(countdown(Date.UTC(2026, 0, 2, 4, 10, 22), Date.UTC(2026, 0, 1)), 'T-1 d 04:10:22');
  assert.equal(countdown(1000, 73000), 'T+00:01:12');
  assert.match(when({ net: Date.UTC(2027, 2, 1), precision: 'M' }), /March 2027/);
  assert.match(when({ net: Date.UTC(2027, 3, 1), precision: 'Q2' }), /^Q2 2027/);
  assert.deepEqual(upcoming([{ net: 5e6 }, { net: 1e6 }, { net: -9e6 }], 0).map(x => x.net), [1e6, 5e6]);
});

test('explain: oceans for points at sea', async () => {
  const { oceanAt } = await import('../src/core/explain.js');
  assert.equal(oceanAt(0, -150), 'the Pacific Ocean'); assert.equal(oceanAt(10, 170), 'the Pacific Ocean');
  assert.equal(oceanAt(30, -40), 'the Atlantic Ocean'); assert.equal(oceanAt(-20, 75), 'the Indian Ocean');
  assert.equal(oceanAt(35, 18), 'the Mediterranean'); assert.equal(oceanAt(-65, 0), 'the Southern Ocean'); assert.equal(oceanAt(25, -88), 'the Atlantic Ocean');
});

test('sky: sunrise and sunset, moonrise, full Moons and their names', async () => {
  const { riseSet, nextFullMoon, craftAt } = await import('../src/core/sky.js');
  // London 2024-06-21: sunrise 03:43 UTC, sunset 20:21 UTC (timeanddate: 04:43 / 21:21 BST)
  const s = riseSet('sun', 51.5072, -0.1276, Date.parse('2024-06-21T00:00:00Z'));
  assert.ok(Math.abs(s.rise - Date.parse('2024-06-21T03:43:00Z')) < 60e3, new Date(s.rise).toISOString());
  assert.ok(Math.abs(s.set - Date.parse('2024-06-21T20:21:00Z')) < 60e3, new Date(s.set).toISOString());
  // solar noon at Greenwich 2024-02-11: 12:00 UTC minus the equation of time (-14 min 14 s), so 12:14:14 (the Sun due south)
  const az = t => altAz(bodyRaDec('sun', jdFromMs(t)), 51.4769, 0, jdFromMs(t)).az;
  let a = Date.parse('2024-02-11T11:50:00Z'), b = Date.parse('2024-02-11T12:40:00Z');
  for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (az(m) < 180) a = m; else b = m; }
  assert.ok(Math.abs(a - Date.parse('2024-02-11T12:14:14Z')) < 60e3, new Date(a).toISOString());
  // the Moon's own horizon (its parallax) by default: rise ~20:43, ~10 min later than on the Sun's -0.833
  const m = riseSet('moon', 51.5072, -0.1276, Date.parse('2024-06-21T00:00:00Z'));
  assert.deepEqual(m, riseSet('moon', 51.5072, -0.1276, Date.parse('2024-06-21T00:00:00Z'), { h0: 0.125 }));
  assert.ok(Math.abs(m.rise - Date.parse('2024-06-21T20:43:00Z')) < 3 * 60e3, new Date(m.rise).toISOString());
  assert.equal(riseSet('sun', 78.2, 15.6, Date.parse('2024-06-21T00:00:00Z')).up, true);       // midnight Sun
  // full Moons: 2024-09-18 02:34 UTC (Harvest, a supermoon with the partial eclipse), 2024-10-17 11:26 (Hunter's, the year's closest)
  const h = nextFullMoon(Date.parse('2024-09-05T00:00:00Z'));
  assert.ok(Math.abs(h.at - Date.parse('2024-09-18T02:34:00Z')) < 2 * 3600e3, new Date(h.at).toISOString()); assert.equal(h.name, 'Harvest Moon'); assert.ok(h.supermoon);
  const k = nextFullMoon(h.at + 86400e3); assert.equal(k.name, "Hunter's Moon"); assert.ok(k.km < 360000, String(k.km));
  assert.equal(nextFullMoon(Date.parse('2025-01-01T00:00:00Z')).name, 'Wolf Moon');
  assert.deepEqual(craftAt({ t0_jd: 10, step_days: 1, xyz: [0, 0, 0, 2, 0, 0] }, 10.5), { x: 1, y: 0, z: 0 });
  assert.equal(craftAt({ t0_jd: 10, step_days: 1, xyz: [0, 0, 0, 2, 0, 0] }, 9), null);
});

test('clouds: an Open-Meteo forecast as a night in words', async () => {
  const { hoursOf, cloudAt, night, sky } = await import('../src/core/clouds.js');
  const t0 = Date.parse('2026-10-05T00:00:00Z') / 1000, H = 3600e3;
  const mk = f => ({ hourly: { time: [...Array(48)].map((_, i) => t0 + i * 3600), cloud_cover: [...Array(48)].map((_, i) => f(i)), precipitation_probability: [...Array(48)].map(() => 10) } });
  const s = Date.parse('2026-10-05T19:00:00Z'), e = Date.parse('2026-10-06T06:00:00Z');
  assert.match(night(hoursOf(mk(() => 5)), s, e).text, /Clear all night/);
  assert.match(night(hoursOf(mk(() => 95)), s, e).text, /Cloudy all night \(95% cloud\)/);
  const gap = night(hoursOf(mk(i => (i >= 21 && i < 25 ? 10 : 90))), s, e);   // clear 21:00-01:00
  assert.equal(gap.clear.length, 1); assert.match(gap.text, /^Clear 21:00 to 01:00, overcast the rest/);
  assert.equal(cloudAt(hoursOf(mk(i => i)), Date.parse('2026-10-05T07:30:00Z')), 7);
  assert.equal(night(hoursOf(mk(() => 5)), s + 5 * 86400e3, e + 5 * 86400e3), null);   // past the forecast
  assert.equal(sky(10), 'clear'); assert.equal(sky(95), 'overcast'); assert.deepEqual(hoursOf({}), []);
});

test('sky: meetings of the Moon and planets (the 2020 great conjunction, a Moon-Venus pass)', async () => {
  const { meetings } = await import('../src/core/sky.js');
  // Jupiter and Saturn, 0.1 deg apart on 2020-12-21
  const g = meetings(Date.parse('2020-12-10T00:00:00Z'), { days: 20 }).find(m => m.ka === 'jupiter' && m.kb === 'saturn');
  assert.ok(g && g.sep < 0.3 && Math.abs(g.at - Date.parse('2020-12-21T18:00:00Z')) < 1.5 * 86400e3, JSON.stringify(g));
  // the crescent Moon passed ~1 deg from Venus on 2023-03-24 (in the evening twilight, so elongation is large enough)
  const v = meetings(Date.parse('2023-03-20T00:00:00Z'), { days: 8 }).find(m => m.ka === 'moon' && m.kb === 'venus');
  assert.ok(v && v.sep < 3 && v.elong > 20, JSON.stringify(v));
});

test('skyfacts: planets, the Moon and bright stars in a sentence', async () => {
  const { bodyFact, starFact } = await import('../src/core/skyfacts.js');
  const { jdFromMs } = await import('../src/core/time.js');
  assert.match(bodyFact('jupiter', jdFromMs(Date.parse('2026-10-05T00:00:00Z'))), /^Jupiter: [\d,]+ million km away right now\. The light you see left it \d+ minutes ago/);
  assert.match(bodyFact('moon', jdFromMs(Date.parse('2026-10-05T00:00:00Z'))), /^The Moon: 3\d\d,\d{3} km away, its light takes 1\.\d seconds/);
  assert.ok(starFact('Vega', 2026).startsWith('Vega: 25 light-years away. The light reaching your eyes left it in 2001.'));
  assert.match(starFact('Deneb', 2026), /left it around 600 BC/);
  assert.match(starFact('Rigel', 2026), /left it in about 1166\./);
});

test('crew: who is in space, from Launch Library 2 astronauts', async () => {
  const { durationDays, fromLL2Astronaut, whoIsUp, crewSentence } = await import('../src/core/crew.js');
  const { readFileSync } = await import('node:fs');
  assert.ok(Math.abs(durationDays('P438DT5H49M19S') - 438.2426) < 1e-3); assert.equal(durationDays('nope'), null);
  const list = JSON.parse(readFileSync(new URL('./fixtures/ll2_astronauts.json', import.meta.url), 'utf8')).results.map(fromLL2Astronaut);
  const w = whoIsUp(list);
  assert.equal(w.total, 14); assert.equal(w.other.length, 1); assert.equal(w.other[0].name, 'Starman');   // the mannequin isn't a person
  assert.equal(w.stations.find(s => s.short === 'Tiangong').crew.length, 3);
  assert.equal(crewSentence(w), '14 people are in space right now: 11 on the ISS and 3 on Tiangong.');
  assert.equal(list[0].flag, '🇺🇸'); assert.equal(fromLL2Astronaut({ name: 'x', wiki: 'javascript:alert(1)' }).wiki, null);
});

test('observer: WGS84 position and axes, and the Sun in the Earth-fixed frame', async () => {
  const { observer, sunEcef } = await import('../src/core/observer.js');
  const o = observer(0, 0); assert.ok(Math.abs(o.pos.x - 6378.137) < 1e-6 && Math.abs(o.up.x - 1) < 1e-12 && Math.abs(o.north.z - 1) < 1e-12 && Math.abs(o.east.y - 1) < 1e-12);
  const pole = observer(90, 0); assert.ok(Math.abs(pole.pos.z - 6356.752) < 1e-3);
  // equinox 2024-03-20 03:06 UTC: the Sun on the equator; at 12:00 UTC it is near overhead at longitude ~ -2 (equation of time)
  const s = sunEcef(Date.parse('2024-03-20T12:00:00Z')); assert.ok(Math.abs(s.z) < 0.01 && s.x > 0.99, JSON.stringify(s));
});

test('clouds: gaps in the forecast are unknown, not clear sky', async () => {
  const { hoursOf, night } = await import('../src/core/clouds.js');
  const t0 = Date.parse('2026-10-05T18:00:00Z') / 1000, rows = hoursOf({ hourly: { time: [0, 1, 2, 3, 4, 5].map(i => t0 + i * 3600), cloud_cover: [90, null, null, null, 95, 92] } });
  assert.equal(rows.length, 3);
  const n = night(rows, (t0 + 0) * 1000, (t0 + 6 * 3600) * 1000); assert.ok(!n || !n.clear.length, JSON.stringify(n));
});

test('round 2 fixes: night window, meteor nights, Moon names, debris, short nights, ICS, flight numbers', async () => {
  const { darkWindow, nextFullMoon, planetsTonight } = await import('../src/core/sky.js');
  const { showersFor } = await import('../src/core/meteors.js');
  const { explainSat } = await import('../src/core/explain.js');
  const { hoursOf, night } = await import('../src/core/clouds.js');
  const { makeIcs } = await import('../src/core/ics.js');
  const { parseFlightQuery, matchesFlight } = await import('../src/core/flight.js');
  // opened at 05:30 UTC in London in December (dark until ~07:30): the tail is skipped for the coming night
  const w = darkWindow(51.5, -0.1, ms('2024-12-10T05:30:00Z'), { minLeft: 2 * 3600e3 });
  assert.ok(w.start > ms('2024-12-10T15:00:00Z') && w.end > ms('2024-12-11T06:00:00Z'), JSON.stringify(w));
  assert.equal(darkWindow(51.5, -0.1, ms('2024-12-10T05:30:00Z')).end < ms('2024-12-10T08:30:00Z'), true);   // without the option: the tail itself
  assert.ok(planetsTonight(51.5, -0.1, ms('2024-12-10T05:30:00Z'), { minLeft: 2 * 3600e3 }).some(p => p.up));
  // the Perseids of 2026 peak on Aug 13 about 02:00 UT (solar longitude 140.0): the night of Aug 12/13 everywhere from Honolulu
  // (UTC-10, where that is the afternoon before it) to Tokyo (UTC+9, the morning after it)
  for (const [lat, lon, t, want] of [[51.5, 0, '2026-08-11T20:00:00Z', 1], [51.5, 0, '2026-08-12T20:00:00Z', 0], [21.3, -157.9, '2026-08-12T07:00:00Z', 1], [21.3, -157.9, '2026-08-13T07:00:00Z', 0], [35.7, 139.7, '2026-08-12T11:00:00Z', 0], [35.7, 139.7, '2026-08-11T11:00:00Z', 1]]) {
    const per = showersFor(lat, lon, ms(t)).find(s => s.name === 'Perseids'); assert.equal(per.nights, want, `${lon} ${t}: ${per.text}`);
  }
  assert.match(showersFor(21.3, -157.9, ms('2026-08-14T07:00:00Z')).find(s => s.name === 'Perseids').text, /peaked last night \(still near its best\)/);
  // 2024: Harvest Moon Sep 18, Hunter's Oct 17, Corn Moon Aug 19 (not a second Harvest)
  assert.equal(nextFullMoon(ms('2024-08-10T00:00:00Z')).name, 'Sturgeon Moon');   // August's, not a second Harvest
  assert.equal(nextFullMoon(ms('2024-09-05T00:00:00Z')).name, 'Harvest Moon'); assert.equal(nextFullMoon(ms('2024-10-01T00:00:00Z')).name, "Hunter's Moon");
  assert.match(explainSat({ name: 'ISS DEB' }), /debris/); assert.match(explainSat({ name: 'CZ-3B R/B' }), /rocket stage/); assert.match(explainSat({ name: 'STARLINK-30000 DEB', layer: 'debris' }), /debris/);
  // a 90-minute midsummer night at 60 N, clear throughout
  const t0 = ms('2026-06-21T22:30:00Z') / 1000, rows = hoursOf({ hourly: { time: [0, 1, 2, 3].map(i => t0 + i * 3600), cloud_cover: [5, 5, 5, 5] } });
  assert.match(night(rows, t0 * 1000, t0 * 1000 + 90 * 60e3).text, /clear/i);
  assert.ok(!/\r(?!\n)/.test(makeIcs([{ uid: 'x', start: 0, title: 'a\rb', details: 'c\rd' }])));
  for (const q of ['AA1234', 'BA0123', 'B61234', 'ACA123']) assert.equal(parseFlightQuery(q).hex, '', q);
  assert.deepEqual(parseFlightQuery('AA1234').callsigns, ['AAL1234', 'AA1234']);
  assert.ok(!matchesFlight({ hex: 'aa1234', flight: 'N712AB' }, parseFlightQuery('AA1234')));
  assert.equal(parseFlightQuery('3c6444').hex, '3c6444'); assert.equal(parseFlightQuery('abcdef').hex, '');   // a hex address needs a digit; "abcdef" is nothing
});

test('the Sun overhead and the day/night line for flat maps (the 2D map\'s terminator)', async () => {
  const { subsolar, nightRing, sunAlt } = await import('../src/core/sky.js');
  // June solstice 2026 (21 June 08:24 UTC): the Sun over the Tropic of Cancer; at 12:00 UTC near Greenwich (equation of time ~ -1.7 min)
  const june = subsolar(Date.parse('2026-06-21T12:00:00Z'));
  assert.ok(Math.abs(june.lat - 23.44) < 0.05, `declination ${june.lat}`);
  assert.ok(Math.abs(june.lon - 0.4) < 0.6, `longitude ${june.lon}`);
  const dec = subsolar(Date.parse('2026-12-21T18:00:00Z'));
  assert.ok(Math.abs(dec.lat + 23.44) < 0.05); assert.ok(Math.abs(dec.lon + 90) < 1.5, `${dec.lon}: six hours west of Greenwich`);
  for (const t of ['2026-06-21T12:00:00Z', '2026-03-20T09:00:00Z', '2026-10-13T15:30:00Z']) {
    const ms = Date.parse(t), s = subsolar(ms);
    assert.ok(sunAlt(s.lat, s.lon, ms) > 89.9, 'sunAlt agrees: straight overhead');
    const ring = nightRing(ms, 5);
    assert.equal(ring.length, 360 / 5 + 1 + 2);
    for (const [lat, lon] of ring.slice(0, -2)) assert.ok(Math.abs(sunAlt(lat, lon, ms)) < 0.3, `${t} ${lat},${lon}: on the horizon`);
    const pole = ring.at(-1)[0]; assert.equal(pole, s.lat > 0 ? -90 : 90, 'closed round the dark pole');
    if (Math.abs(s.lat) > 2) assert.ok(sunAlt(pole > 0 ? 89 : -89, 0, ms) < 0, 'and that pole is dark');   // (near an equinox both are on the horizon)
  }
});
