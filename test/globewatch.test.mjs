// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// The globe's watch cards (eclipses, near misses, flybys, re-entries) and the stepped zoom, checked offline. The globe's
// modules touch the DOM and Cesium, so the pieces are read from the source text, not imported.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chooseElements } from '../src/core/history.js';

const read = p => readFileSync(new URL('../src/globe/' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('eclipses: the watch counter starts as a number, so a picked eclipse is not dropped', () => {
  const src = read('eclipses.js'), init = src.match(/const Ecl = (\{[^}]*\});/)[1];
  const Ecl = new Function('return ' + init)();
  assert.equal(Ecl.tok, 0);
  const tok = ++Ecl.tok; assert.ok(tok === Ecl.tok, 'the token equals itself after the wait (NaN would not)');
  assert.match(src, /const tok = \+\+Ecl\.tok; await prepare\(e\); if \(tok !== Ecl\.tok\) return;/);
});

test('near misses: both objects stay on screen for an approach near the end of the 7 days', () => {
  // the week rule itself: an element set 1.2 days old is dropped 6.5 days ahead
  const now = Date.UTC(2026, 10, 16), d = new Date(now - 1.2 * 864e5), doy = (d - Date.UTC(2026, 0, 1)) / 864e5 + 1;
  const l1 = `1 25544U 98067A   26${doy.toFixed(8).padStart(12, '0')}  .00010000  00000-0  18000-3 0  9990`;
  const r = chooseElements([{ id: '25544', l1, l2: '', group: 'stations' }], null, now + 6.5 * 864e5);
  assert.deepEqual(r.sets, [null]);
  const sats = read('satellites.js'), cj = read('conjunctions.js');
  assert.match(sats, /r\.sets\[i\] \|\| \(this\.keep\.has\(s\.id\) \? \[s\.today\.l1, s\.today\.l2\] : null\)/, 'pinned satellites fall back to today\'s elements');
  assert.match(sats, /const key = near \? '' : `[^`]*this\.keep\.size[^`]*`/, 'a new pin re-chooses the element sets');
  assert.ok(cj.indexOf('Sats.keep = new Set([a, b]') < cj.indexOf('Time.setJd(jdFromMs(r.tca - LEAD_MS), 1)'), 'pinned before the clock moves');
  assert.match(cj, /if \(this\.active\) \{[^}]*Sats\.keep = new Set\(\);/, 'and released when the watch ends');
});

test('near misses: the HUD rewrites two texts, not the buttons; switched-on layers show in the dock', () => {
  const cj = read('conjunctions.js'), hud = cj.slice(cj.indexOf('updateHud(first = false)'), cj.indexOf('stop(live = true)'));
  const early = hud.indexOf('if (!first) {'), build = hud.indexOf('card.innerHTML = html');
  assert.ok(early > 0 && early < build && /if \(!first\) \{[^\n]*return; \}/.test(hud), 'later ticks return before the card is rebuilt');
  assert.match(hud, /<dd id="cjRange">/);
  assert.match(cj, /if \(turned\) \{ syncDock\(\); hooks\.applyVisibility\(\); \}/);
});

test('list cards clear the last selection (orbit line, country outline) when they open', () => {
  for (const f of ['conjunctions.js', 'flybys.js', 'reentry.js']) {
    const src = read(f), open = src.slice(src.indexOf('async openList('), src.indexOf('card.innerHTML', src.indexOf('async openList(')));
    assert.match(open, /hooks\.clearSelection\(\)/, f);
  }
});

test('flybys: a pass in the last hour reads "passed", not "in passed"', () => {
  const src = read('flybys.js'), ago = new Function('return ' + src.match(/const ago = (ms => \{[^\n]*\});/)[1])();
  const label = new Function('ago', 'r', 'now', 'return `' + src.match(/UTC · (\$\{r\.tca > now[^·]*\}) ·/)[1] + '`');
  assert.equal(label(ago, { tca: 1000 }, 600e3), 'passed');
  assert.equal(label(ago, { tca: 1800e3 }, 0), 'in 30 min');
});

test('stepped zoom while following steps by the distance to the object, not the height above the Earth', () => {
  const src = read('navpad.js'), zoom = src.slice(src.indexOf('function zoom(factor)'), src.indexOf('function orient('));
  const lock = zoom.indexOf('if (locked) {'), h = zoom.indexOf('const h = camHeight();');
  assert.ok(lock > 0 && lock < h, 'the followed case is handled before the height is read');
  const step = new Function('d', 'factor', 'Follow', 'return ' + zoom.match(/return ease\((Math\.max\(0, [^\n]*\)), factor\);/)[1].replace('floor', '5'));
  assert.ok(Math.abs(step(170, 0.55) - 76.5) < 1e-9, '170 m from the ISS, + moves 76.5 m');
  assert.equal(step(6, 0.55), 1, 'never through the object');
  assert.ok(Math.abs(step(170, 1.8) - 136) < 1e-9);
});
