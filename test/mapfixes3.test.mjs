// 2D map fixes that can be checked without a browser: the functions are read out of the source (the modules need a DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('fmt.mins rounds to whole minutes before splitting hours', () => {
  const src = read('src/map/util.js').match(/\n\s*mins: (m => \{.*?\}),\s/)[1];
  const mins = new Function('return ' + src)();
  assert.equal(mins(119.6), '2 h 0 min');
  assert.equal(mins(179.5), '3 h 0 min');
  assert.equal(mins(59.6), '1 h 0 min');
  assert.equal(mins(59.4), '59 min');
  assert.equal(mins(125), '2 h 5 min');
  for (let m = 0; m < 600; m += 0.1) assert.ok(!/ 60 min/.test(mins(m)), String(m));
});

test('the glyph canvas compares and sets whole pixels (fractional device pixel ratios)', () => {
  const eng = read('src/map/engine.js');
  assert.match(eng, /const w = Math\.round\(size\.x \* dpr\), h = Math\.round\(size\.y \* dpr\)/);
  assert.match(eng, /if \(c\.width !== w \|\| c\.height !== h\) \{ c\.width = w; c\.height = h;/);
});

test('radio: only https streams (the page CSP allows no http media) and a numeric bitrate', () => {
  const a = read('src/map/audio.js');
  assert.match(a, /filter\(x => \/\^https:/);
  assert.match(a, /bitrate: Math\.round\(Number\(x\.bitrate\)\) \|\| 0/);
  assert.match(read('open-overwatch.html'), /media-src 'self' data: blob: https:;/);
});

test('Pause reaches live transit and the aisstream socket', () => {
  assert.match(read('src/map/cities.js'), /want = lyTransit\.on && !Feeds\.paused &&/);
  assert.match(read('src/map/feeds.js'), /if \(Feeds\.paused\) AisWs\.close\(\); else if \(lyShipsWs\.on\) AisWs\.connect\(\)/);
});

test('every glyph kind has a readable hover name', () => {
  const table = read('src/map/detail.js').match(/const kindName = \{([^}]*)\}/)[1];
  for (const k of ['alpr', 'milarea', 'buoy', 'dart', 'tide', 'airq', 'reentry']) assert.ok(table.includes(' ' + k + ": '"), k);
});
