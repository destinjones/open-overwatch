// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// The globe's phone layout and boot fixes from the 2026-10-17 audit, checked offline: the boot watchdog (run in a small
// fake page), push-to-talk's Space guard, and the CSS that keeps the dock, the card and the time-travel strip apart.
// The globe's modules touch the DOM, so the pieces are read from the source text, not imported.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('globe.html'), css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));

// ---- the boot watchdog, in a fake page
const watchdog = html.match(/<script>(\/\* Boot watchdog[\s\S]*?)<\/script>/)[1];
class El {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.text = ''; this.listeners = {}; this.classes = new Set(); this.attrs = {}; }
  get textContent() { return this.text + this.children.map(c => typeof c === 'string' ? c : c.textContent).join(''); }
  set textContent(t) { this.text = String(t); this.children = []; }
  get firstElementChild() { return this.children.find(c => typeof c !== 'string') || null; }
  get classList() { return { add: c => this.classes.add(c), remove: c => this.classes.delete(c), contains: c => this.classes.has(c) }; }
  append(...xs) { this.children.push(...xs); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  getContext() { return null; }
}
function page({ cesium = true, webgl = true, booted = false, protocol = 'https:' } = {}) {
  const boot = new El('div'), box = new El('div'); box.textContent = 'Initialising orbital view…'; boot.append(box);
  const timers = [], listeners = [];
  const win = {
    location: { protocol, href: 'https://example.org/globe.html#c=1,2,3', reload() { win.reloaded = true; } },
    document: { getElementById: id => id === 'boot' ? boot : null, createElement: tag => { const e = new El(tag); if (tag === 'canvas') e.getContext = k => webgl && k === 'webgl' ? {} : null; return e; } },
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }),
    ErrorEvent: class ErrorEvent { constructor(o) { Object.assign(this, o); } },
  };
  win.window = win;
  if (cesium) win.Cesium = {};
  if (booted) win.OO3D = {};
  vm.runInNewContext(watchdog, win);
  const run = (max = Infinity) => { for (const t of timers.splice(0)) if (t.ms <= max) t.fn(); };
  const fire = e => listeners.filter(l => l.type === 'error').forEach(l => l.fn(e));
  const links = () => box.children.filter(c => typeof c !== 'string').flatMap(p => p.children).filter(c => typeof c !== 'string' && c.tagName === 'A');
  return { win, boot, box, timers, listeners, run, fire, links };
}

test('boot watchdog: a healthy boot is never touched, however slow', () => {
  const p = page({ booted: true });
  assert.ok(p.listeners.some(l => l.type === 'error' && l.capture), 'listens in the capture phase (script load errors do not bubble)');
  assert.ok(p.timers.some(t => t.ms === 20000), 'a 20 s timer');
  p.fire({ target: { tagName: 'SCRIPT' } }); p.run();
  assert.equal(p.box.textContent, 'Initialising orbital view…');
  assert.ok(!p.boot.classList.contains('fail'));
});

test('boot watchdog: the CDN blocked says so, with Retry and the 2D map', () => {
  const p = page({ cesium: false });
  p.fire({ target: { tagName: 'SCRIPT', src: 'https://cdn.jsdelivr.net/npm/cesium@1.146.0/Build/Cesium/Cesium.js' } });
  p.run(5000);
  assert.match(p.box.textContent, /didn't load from cdn\.jsdelivr\.net/);
  assert.ok(p.boot.classList.contains('fail'));
  const [retry, map] = p.links();
  assert.equal(retry.textContent, 'Retry'); assert.equal(map.textContent, 'Open the 2D map'); assert.equal(map.href, 'open-overwatch.html');
  let prevented = false; retry.listeners.click({ preventDefault: () => { prevented = true; } });
  assert.ok(prevented && p.win.reloaded, 'Retry reloads (a link to the same #hash would not)');
});

test('boot watchdog: no WebGL, a thrown error, a timeout, and what it ignores', () => {
  const nogl = page({ webgl: false });
  nogl.fire(new nogl.win.ErrorEvent({ filename: 'https://cdn.jsdelivr.net/npm/cesium@1.146.0/Build/Cesium/Cesium.js', message: 'WebGL' })); nogl.run(5000);
  assert.match(nogl.box.textContent, /no WebGL/);
  const thrown = page();
  thrown.fire(new thrown.win.ErrorEvent({ filename: 'https://example.org/src/globe/viewer.js' })); thrown.run(5000);
  assert.match(thrown.box.textContent, /could not start/);
  const slow = page(); slow.run();
  assert.match(slow.box.textContent, /taking much longer/);
  const downloading = page({ cesium: false }); downloading.run();
  assert.match(downloading.box.textContent, /still downloading/, 'a slow Cesium.js on the 20 s timer');
  assert.doesNotMatch(downloading.box.textContent, /blocking/, 'is not called blocked');
  const ext = page({ cesium: false });
  ext.fire(new ext.win.ErrorEvent({ filename: 'chrome-extension://abc/content.js' })); ext.fire(new ext.win.ErrorEvent({ filename: '' }));
  assert.equal(ext.timers.length, 1, 'an extension or injected script throwing is not the globe failing');
  const quiet = page();
  quiet.fire({ target: { tagName: 'IMG' } }); quiet.fire(new quiet.win.ErrorEvent({ filename: 'https://example.org/src/app/shell.js' }));
  assert.equal(quiet.timers.length, 1, 'an image that failed, or the shell, is not the globe failing');
  const file = page({ cesium: false, protocol: 'file:' }); file.run();
  assert.equal(file.box.textContent, 'Initialising orbital view…', 'file:// keeps its own note');
  assert.doesNotMatch(watchdog, /innerHTML|insertAdjacentHTML|document\.write/, 'text and links only');
});

test('boot watchdog: it sits before the Cesium script, so it hears that script fail', () => {
  assert.ok(html.indexOf('Boot watchdog') < html.indexOf('Build/Cesium/Cesium.js"'));
});

// ---- push to talk
test('push-to-talk: Space arms the mic only over the globe or with nothing focused', () => {
  const src = read('src/globe/voice.js');
  const NOT_PTT = src.match(/const NOT_PTT = ('[^']+');/)[1], fn = src.match(/const pttTarget = (\(t, doc = document\) => [^\n]+);/)[1];
  const pttTarget = Function('document', `const NOT_PTT = ${NOT_PTT}; return ${fn};`)(null);
  const sel = s => s.split(',').map(x => x.trim());
  // a fake element: what it is (selectors it matches) and whether it sits inside #globe
  const el = (is = [], inGlobe = false) => ({ closest: s => sel(s).includes('#globe') ? (inGlobe ? {} : null) : sel(s).some(x => is.includes(x)) ? {} : null });
  const doc = { body: el(), documentElement: el() };
  assert.ok(pttTarget(doc.body, doc), 'nothing focused');
  assert.ok(pttTarget(el([], true), doc), 'the globe itself (a11y.js gives it tabindex 0)');
  for (const t of ['summary', 'a[href]', '[role=button]', '[role=slider]', 'button', 'input', 'select', 'textarea'])
    assert.ok(!pttTarget(el([t]), doc), `${t} keeps its Space`);
  assert.ok(!pttTarget(el([]), doc), 'any other focused element outside the globe ([tabindex] cards and lists) too');
  assert.ok(!pttTarget(el(['button'], true), doc), 'a control inside #globe');
  assert.match(src, /\|\| !pttTarget\(e\.target\)\) return;/, 'the keydown handler uses it');
});

// ---- layout
test('phones: the dock and the card never share their slot', () => {
  const m = read('src/globe/mobile.js');
  assert.match(m, /^\s*if \(k === 'layers'\) \{ if \(!\$\('#dock'\)\.classList\.contains\('open'\)\) hooks\.closeCard\?\.\(\); \$\('#btnDock'\)\.click\(\); sync\(\); \} else if \(k === 'lookup'\) band\.querySelector\('\[data-go="lookup"\]'\)\.click\(\); else northUp\(\);$/m,
    'opening Layers closes the card (and Look up and North stay wired, not swallowed by a comment)');
  assert.match(m, /new MutationObserver\(\(\) => \{ const now = \$\('#card'\)\.classList\.contains\('show'\); if \(now && !cardShown\) \$\('#dock'\)\.classList\.remove\('open'\)/, 'a card that opens closes the dock');
  assert.match(css, /body\.m #dock\.open ~ #card\.show\{display:none\}/, 'the CSS backstop');
  assert.ok(html.indexOf('<aside id="dock"') < html.indexOf('<section id="card"'), 'the ~ backstop needs the dock first');
});

// the "layout" part of the sheet, and its media blocks by condition
const layout = css.slice(css.indexOf('/* ---- The layout'));
const media = q => { const i = layout.indexOf(`@media ${q}{`); assert.ok(i >= 0, q); let j = layout.indexOf('{', i) + 1, d = 1; const s = j; while (d) { const c = layout[j++]; if (c === '{') d++; else if (c === '}') d--; } return layout.slice(s, j - 1); };
const COMPACT = read('src/globe/env.js').match(/export const COMPACT = '([^']+)'/)[1];

test('one compact condition: the page, Earth now and body.m switch together, live', () => {
  assert.ok(css.split(`@media ${COMPACT}{`).length === 3, 'globe.html: the phone rules and the layout');
  assert.ok(read('src/globe/now.css').includes(`@media ${COMPACT}{`), 'now.css');
  for (const f of ['globe.html', 'src/globe/now.css', 'src/globe/ops.css', 'src/globe/radio.css']) assert.doesNotMatch(read(f), /@media \(max-width:820px\)\{/, `${f}: no phone rules that leave out a phone held sideways`);
  const m = read('src/globe/mobile.js');
  assert.match(m, /classList\.toggle\('m', on\)/); assert.match(m, /onCompact\(set\)/);
});

test('compact: every panel has a bottom, a height limit and side insets, and scrolls inside', () => {
  const c = media(COMPACT), rule = c.match(/#dock,#card,#nerd,#wx,#tt,#now,#rdTuner\{([^}]*)\}/)[1];
  for (const d of ['left:var(--sl)', 'right:var(--sr)', 'top:auto', 'bottom:var(--mb)', 'max-height:calc(100dvh - var(--mt) - var(--mb))']) assert.ok(rule.includes(d), d);
  assert.match(c, /--sl:max\(10px,env\(safe-area-inset-left,0px\)\);--sr:max\(10px,env\(safe-area-inset-right,0px\)\)/);
  assert.match(c, /#toast\{top:auto;/, 'not stretched between two edges');
  assert.match(css, /#wx\{[^}]*overflow:auto/); assert.match(css, /\.wx-head\{position:sticky/, 'the weather close button stays in view');
  for (const m of css.matchAll(/:has\(/g)) { let i = m.index + m[0].length, d = 1; const from = i; while (d) { if (css[i] === '(') d++; else if (css[i] === ')') d--; i++; } assert.ok(!css.slice(from, i).includes(':has('), 'browsers drop a rule with :has() inside :has(): ' + css.slice(m.index, i)); }
});

test('phones: a card opened under Time travel sits above the strip; sideways they stand side by side', () => {
  const c = media(COMPACT);
  assert.match(c, /#tt\{max-height:var\(--tt\)\}/); assert.match(c, /body\.tt-open\{--lift:calc\(10px \+ var\(--tt\)\)\}/, 'the card starts where the strip ends');
  assert.ok(c.indexOf('body.rd-open{--lift:') < c.indexOf('body.tt-open{--lift:'), 'both open: time travel hides the radio, so its height counts');
  assert.match(c, /#card\.show\{bottom:calc\(var\(--mb\) \+ var\(--lift\)\);max-height:calc\(100dvh - var\(--mt\) - var\(--mb\) - var\(--lift\)\)\}/);
  assert.match(c, /tt-open:has\(#card\.show\)\{[^}]*--tt:min\(52dvh,calc\(100dvh - var\(--mt\) - var\(--mb\) - 120px\)\)/, 'and the strip leaves the card its room');
  assert.doesNotMatch(c, /ms-slim\)\{bottom/, 'Measure\'s slim strip stands on the open strip too');
  assert.match(c, /#toast\{[^}]*bottom:calc\([^;]*var\(--lift\)/);
  assert.doesNotMatch(css, /(tt|rd)-open #card\{/, 'only a shown card moves up: a closed one lifted that high would not slide off screen');
  assert.match(css, /body\.tt-open :is\(#wx,#rdTuner\)\{display:none\}/, 'nothing left focusable under time travel');
  const side = media('(max-width:820px) and (min-width:480px) and (max-height:599px),(pointer:coarse) and (min-width:480px) and (max-height:599px)');
  assert.match(side, /body:is\(\.rd-open,\.tt-open\)\{--lift:0px\}/, 'side by side: nothing to stand on');
  assert.match(side, /#dock,#now,#wx,#tt,#rdTuner\{right:calc\(50% \+ 5px\)/); assert.match(side, /body\.tt-open #card\.show\{left:calc\(50% \+ 5px\);bottom:var\(--mb\)/);
});

test('wide: strips and the sensor rail take the room between the left panel and the card', () => {
  assert.match(layout, /#tt,#wx,#rdTuner\{left:var\(--l\);right:var\(--r\);margin:0 auto\}/);
  assert.match(layout, /#opsRail\{left:var\(--l\);right:var\(--rail-r\)/);
  const w = +css.match(/#card\{position:fixed;[^}]*width:(\d+)px/)[1], r = +layout.match(/body\.card-open\{--r:(\d+)px\}/)[1], l = +layout.match(/body\.nw-open\{--l:(\d+)px\}/)[1];
  assert.ok(r >= 14 + w + 8, 'clear of the card'); assert.ok(l >= 14 + +read('src/globe/now.css').match(/#now\{[^}]*width:(\d+)px/)[1] + 8, 'and of Earth now\'s buttons');
  assert.match(layout, /body:not\(\.m\) #dock\.shut\{display:none\}/); assert.match(read('src/globe/layers.js'), /toggle\('shut'/);
  assert.match(css, /\.cj\{flex:none;/, 'list rows keep their height when the list is taller than its box');
});

test('coarse pointers: the small controls get finger-sized, after the rules they override', () => {
  const blocks = src => [...src.matchAll(/@media \(pointer:coarse\)\{/g)].map(m => {   // each block's body, to its matching brace
    let i = m.index + m[0].length, depth = 1; const start = i;
    while (depth && i < src.length) { if (src[i] === '{') depth++; else if (src[i] === '}') depth--; i++; }
    return src.slice(start, i - 1);
  });
  const coarse = blocks(css), has = sel => coarse.some(b => b.includes(sel));
  assert.ok(coarse.some(b => /input:not\([^{]*select,textarea\{font-size:16px!important\}/.test(b)), 'fields at 16 px: iOS zooms into smaller ones');
  for (const sel of ['#lookup select,#lookup .lu-when input{min-height:40px}', '.tt-st .tt-on{min-height:36px', '#tt .x,.wx-head .x{font-size:24px'])
    assert.ok(has(sel), sel);
  for (const [base, bump] of [['.tt-st .tt-on{padding:3px 7px;min-height:0}', '.tt-st .tt-on{min-height:36px'], ['#tt .x{position:sticky', '#tt .x,.wx-head .x{font-size:24px'], ['.wx-head .x{border:0', '#tt .x,.wx-head .x{font-size:24px'], ['#lookup select{', '#lookup select,#lookup .lu-when input{min-height:40px}']])
    assert.ok(css.indexOf(base) >= 0 && css.indexOf(base) < css.indexOf(bump), `${bump} comes after ${base}`);
  const radio = read('src/globe/radio.css');
  assert.ok(blocks(radio).some(b => b.includes('#rdTuner .rd-x{font-size:24px')), 'radio.css has the bump in a coarse block');
  assert.ok(radio.indexOf('#rdTuner .rd-x{font-size:17px') < radio.indexOf('@media (pointer:coarse){#rdTuner .rd-x{font-size:24px'), 'the radio tuner\'s close too');
});

test('desktop toasts clear the OPS rail', () => {
  const rail = read('src/globe/ops.css').match(/#opsRail\{[^}]*top:calc\((\d+)px/)[1], btn = read('src/globe/ops.css').match(/#opsRail button\{[^}]*height:(\d+)px/);
  const toast = +css.match(/#toast\{position:fixed;left:50%;top:calc\((\d+)px/)[1];
  assert.ok(toast >= +rail + (btn ? +btn[1] : 30) + 8, `toast top ${toast}px, rail ${rail}px`);
});

test('copy: no "prototype" on the shipped globe; the gesture note fits the device; Look up says why it shows Greenwich', () => {
  assert.doesNotMatch(html.match(/<div class="brand glass">[\s\S]*?<\/div><\/div>/)[0], /prototype/i);
  const layers = read('src/globe/layers.js');
  assert.match(layers, /PHONE \? 'Drag to turn, pinch to zoom, two fingers up or down to tilt\. Tap anything for details\.'/);
  const lu = read('src/globe/lookup.js');
  assert.match(lu, /name: 'Greenwich \(example\)'/);
  assert.match(lu, /if \(!loc\) noLocation\(S\.geoErr\);/, 'a refused location is explained, with Allow location');
  assert.match(lu, /b\.textContent = 'Allow location'/);
});
