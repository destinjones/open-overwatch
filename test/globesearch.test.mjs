// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// The globe's search order (src/globe/searchrank.js), and fixes of the 2026-12 debugging run that can only be read from the
// source text (the globe's modules need a page): the warm-up pixel, the terrain request, the sliders, the live cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { matchRank, airportRank, placeRank, townFirst, unsure, byRank, ALIAS_HIT, EXACT, STARTS, TOWN, INSIDE, NONE } from '../src/globe/searchrank.js';

const read = p => readFileSync(new URL('../src/globe/' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('search rank: exact, the start of a word, inside a word, none', () => {
  assert.equal(matchRank('Japan', 'Japan'), EXACT); assert.equal(matchRank('reunion', 'Réunion'), EXACT);
  assert.equal(matchRank('etna', 'Mount Etna'), STARTS); assert.equal(matchRank('etna', 'Vietnam'), INSIDE);
  assert.equal(matchRank('iss', 'Axiom Space Mission 5'), INSIDE); assert.equal(matchRank('iss', 'ISS (ZARYA)'), STARTS);
  assert.equal(matchRank('starlink 1007', 'STARLINK-1007'), EXACT); assert.equal(matchRank('falcon 9', 'Crew-14', 'Falcon 9 Block 5'), STARTS);
  assert.equal(matchRank('iss', 'Hubble'), NONE); assert.equal(matchRank('', 'Hubble'), NONE); assert.equal(matchRank('x', null, undefined), NONE);
  assert.equal(matchRank('東京', '東京都'), INSIDE);   // letters the normalizer drops still match as typed
});

test('search order: the best match first, equal ones as they came, a note under its result', () => {
  const l = byRank([{ n: 'Vietnam', rank: INSIDE }, { n: 'Etna', rank: STARTS }, { n: 'note' }, { n: 'Etna 2', rank: STARTS }, { n: 'ISS', rank: ALIAS_HIT }]);
  assert.deepEqual(l.map(x => x.n), ['ISS', 'Etna', 'note', 'Etna 2', 'Vietnam']);
});

test('search order: a town beats its airports, an airport called by its own name does not wait', () => {
  const enter = (q, local, places) => { const l = local.map(([name, city]) => ({ n: name, rank: airportRank(q, name, city) })); return (unsure(l) ? byRank([...l, ...places.map(n => ({ n, rank: placeRank(q, n) }))]) : l)[0].n; };
  assert.equal(enter('Tokyo', [['Tokyo Haneda International Airport', 'Tokyo'], ['Narita International Airport', 'Tokyo (Narita)']], ['Tokyo Tower', 'Tokyo']), 'Tokyo');
  assert.equal(enter('paris', [['Paris-Le Bourget International Airport', 'Paris'], ['Charles de Gaulle International Airport', 'Paris (Roissy-en-France, Val-d\'Oise)']], ['Paris']), 'Paris');
  assert.equal(enter('london', [['London Southend Airport', 'Southend-on-Sea, Essex']], ['London']), 'London');
  assert.equal(enter('heathrow', [['London Heathrow Airport', 'London']], ['Heathrow']), 'London Heathrow Airport');
  assert.equal(enter('london gatwick', [['London Gatwick Airport', 'Crawley, West Sussex']], ['London Gatwick Airport', 'Gatwick']), 'London Gatwick Airport');
  assert.equal(enter('tokyo', [['Tokyo Haneda International Airport', 'Tokyo']], []), 'Tokyo Haneda International Airport');   // the geocoder did not answer
  assert.equal(airportRank('etna', 'Vietnam Field', 'Hue'), INSIDE); assert.equal(airportRank('lae', 'Lae', 'Lae'), EXACT);
  const l = (q, towns) => townFirst(q, [{ kind: 'obj', rank: STARTS }, { kind: 'country', rank: STARTS }, { kind: 'obj', rank: EXACT }], towns).map(r => r.rank);   // "Municipality of Paris", an employer
  assert.deepEqual(l('paris', ['Lyon', 'Paris']), [TOWN, STARTS, EXACT]); assert.deepEqual(l('etna', ['Catania']), [STARTS, STARTS, EXACT]);
  assert.ok(STARTS < TOWN && TOWN < INSIDE);
  assert.equal(unsure([]), true); assert.equal(unsure([{ kind: 'note' }]), true); assert.equal(unsure([{ rank: STARTS }]), false); assert.equal(unsure([{ rank: TOWN }]), true);
});

test('time travel: the satellite line says what is drawn and what is hidden, ahead of now too', () => {
  const src = read('timetravel.js'), f = src.slice(src.indexOf('function satWords('), src.indexOf('function statusRows('));
  const words = new Function('MAX_GAP_DAYS', 'fmt', 'esc', f + 'return satWords;')(7, n => n.toLocaleString('en-US'), String);
  assert.equal(words({ day: null, archived: 0, today: 0, hidden: 18550 }, true, false), 'hidden: no element sets within 7 days of this time');
  assert.match(words({ day: null, archived: 0, today: 0, hidden: 18550 }, true, true), /archive keeps 30 days/);
  assert.equal(words({ day: null, archived: 0, today: 14481, hidden: 4069 }, true, false), "14,481 from today's elements · 4,069 hidden (nothing within 7 days)");
  assert.equal(words(null, true), "today's elements"); assert.equal(words(null, false), '…');
  const ahead = src.slice(src.indexOf('if (isAhead(ms)) return'), src.indexOf('if (!past)'));
  assert.doesNotMatch(ahead, /satellites and the sky/); assert.match(ahead, /row\('Satellites', sat\)/);
});

test('earthquakes: a silent USGS is still "no answer" after a trip to the past and back', async () => {
  const src = read('quakes.js'), body = src.slice(src.indexOf('export const Quakes = {')).replace('export const Quakes =', 'return');
  const row = { textContent: '' }, clock = { past: false }, no = () => { }, reject = async () => { throw new Error('blocked'); };
  const deps = { emsc: { load: async () => [], list: [] }, emscAsk: no, getJSON: reject, usgsUrl: no, Time: { nowMs: () => 0 }, isPast: () => clock.past, retry: { ok: no, claim: () => false, failed: no }, L: { quakes: { on: true } },
    quakeDays: () => [1], day: reject, hooks: { updateStats: no }, state: {}, qkPts: { removeAll: no }, setCount: (id, n) => { row.textContent = n ? String(n) : ''; }, document: { getElementById: () => row }, toast: no, console: { warn: no } };
  const Q = new Function(...Object.keys(deps), body)(...Object.values(deps));
  await assert.rejects(Q.load()); assert.equal(row.textContent, 'no answer');
  clock.past = true; await Q.sync(); assert.equal(row.textContent, 'no answer');
  clock.past = false; await Q.sync(); assert.equal(row.textContent, 'no answer'); assert.equal(Q.failed, true); assert.equal(Q.answered, false);
});

test('weather warm-up: its pixel is really transparent (a half-opaque blue one painted the whole Earth)', () => {
  const src = read('weather.js'), b = Buffer.from(src.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)'/)[1], 'base64');
  let idat = null, type = 0;
  for (let p = 8; p < b.length;) { const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8); if (t === 'IHDR') type = b[p + 17]; if (t === 'IDAT') idat = b.subarray(p + 8, p + 8 + n); p += 12 + n; }
  assert.equal(type, 6); assert.equal(inflateSync(idat)[4], 0);   // one filter byte, then R, G, B, A
});

test('terrain asks for no vertex normals: they switch off the day and night alpha of the city lights', () => {
  assert.match(read('terrain.js'), /requestVertexNormals: false/);
});

test('sliders: weather reads the new time before anything writes the old one; time travel keeps the keyboard', () => {
  const h = read('weather.js').match(/#wxSlider'\)\.oninput = (e => \{.*?\n?\});/)[1], slider = { value: '40' }, W = { play() { slider.value = '5'; }, set(v) { W.at = v; } };
  new Function('Weather', `return ${h}`)(W)({ target: slider });
  assert.equal(W.at, 40);
  assert.match(read('timetravel.js'), /if \(byPointer\) slide\.blur\(\)/);
});

test('eclipse card: after the first time only its two texts are rewritten', () => {
  const s = read('eclipses.js'), hud = s.slice(s.indexOf('function hud('), s.indexOf('function stop('));
  assert.ok(hud.indexOf('if (!first) { for') > 0 && hud.indexOf('if (!first) { for') < hud.indexOf('card.innerHTML'));
  assert.match(hud, /id="eclNow"/); assert.match(hud, /id="eclWhere"/);
});

test('detection boxes skip satellites that time travel hides; USGS silence is not zero quakes', () => {
  assert.match(read('ops.js'), /for \(const s of Sats\.list\) if \([^)]*!s\.gone\) yield/);
  assert.match(read('ui.js'), /Quakes\.answered \? fmt\(Quakes\.list\.length\) : '—'/);
});
