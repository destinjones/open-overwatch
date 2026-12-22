// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// Loads pages at many screen sizes in headless Edge (GPU) and measures what breaks a layout: sideways overflow,
// controls off the screen, controls covered by something else, small tap targets, tiny text, inputs iOS would zoom.
//   node brand/tools/screen_sweep.mjs                                  every page, every size
//   node brand/tools/screen_sweep.mjs --page globe.html --size 320x568,844x390
//   node brand/tools/screen_sweep.mjs --page globe.html --eval "document.querySelector('#x').click()" --settle 2000
// Options: --out DIR (screenshots + sweep.json), --wait MS after load, --settle MS after each resize/--eval, --no-shots,
//          --init JS (before the page's own scripts; this skips the first-run hint cards:
//          "localStorage.setItem('oo-hints','{\"globe\":1,\"map\":1}')"),
//          --base URL (a site already up, instead of its own serve.js), --scroll (step through long pages first).
// The live feeds that must not see automated runs (CelesTrak above all) are always blocked.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { launch, sleep, WORK } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const has = n => process.argv.includes('--' + n);
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
// width, height, device pixel ratio, class; one page load per class, then resizes inside it
const SIZES = [
  [320, 568, 2, 'phone'], [344, 882, 2.5, 'phone'], [360, 640, 3, 'phone'], [375, 667, 2, 'phone'], [390, 844, 3, 'phone'],
  [412, 915, 2.6, 'phone'], [430, 932, 3, 'phone'], [568, 320, 2, 'phone'], [667, 375, 2, 'phone'], [844, 390, 3, 'phone'], [932, 430, 3, 'phone'],
  [600, 960, 2, 'tablet'], [768, 1024, 2, 'tablet'], [820, 1180, 2, 'tablet'], [1024, 768, 2, 'tablet'], [1180, 820, 2, 'tablet'], [1024, 1366, 2, 'tablet'],
  [1024, 600, 1, 'desktop'], [1280, 720, 1, 'desktop'], [1366, 768, 1, 'desktop'], [1536, 864, 1.25, 'desktop'], [1920, 1080, 1, 'desktop'],
  [2560, 1440, 1, 'desktop'], [3440, 1440, 1, 'desktop'], [3840, 2160, 1, 'desktop'],
];
const PAGES = ['index.html', 'globe.html', 'solar.html', 'open-overwatch.html', 'tonight.html', 'about.html', 'guide.html', 'teach/index.html',
  'sky/index.html', 'sky/hi/index.html', 'india/index.html', 'india/hi/index.html', 'offline.html', '404.html'];
const BLOCK = ['*celestrak*', '*adsb*', '*opensky*', '*aisstream*', '*airplanes.live*'];

/** Runs in the page: the layout problems at the current size. */
function measure() {
  const W = innerWidth, H = innerHeight, out = { overflow: null, off: [], covered: [], small: [], tiny: [], zoom: [] };
  const name = e => (e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')
    + ' "' + (e.getAttribute('aria-label') || e.innerText || e.title || '').trim().replace(/\s+/g, ' ').slice(0, 30) + '"');
  const shown = e => { if (!e.checkVisibility || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const scroller = (e, ax) => { for (let p = e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) { const s = getComputedStyle(p); if (/auto|scroll/.test(ax === 'x' ? s.overflowX : s.overflowY) && (ax === 'x' ? p.scrollWidth > p.clientWidth + 1 : p.scrollHeight > p.clientHeight + 1)) return p; } return null; };
  const de = document.documentElement, pageY = de.scrollHeight > H + 2 && !/hidden|clip/.test(getComputedStyle(document.body).overflowY + getComputedStyle(de).overflowY);
  const sw = Math.max(de.scrollWidth, document.body.scrollWidth);
  if (sw > de.clientWidth + 1) {
    const wide = [...document.body.querySelectorAll('*')].filter(e => shown(e) && e.getBoundingClientRect().right > de.clientWidth + 1 && !scroller(e, 'x')).slice(-4).map(name);
    out.overflow = { by: sw - de.clientWidth, hidden: /hidden|clip/.test(getComputedStyle(document.body).overflowX + getComputedStyle(de).overflowX), wide };
  }
  const ctl = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=switch],[tabindex="0"]')].filter(shown);
  for (const e of ctl) {
    const r = e.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, n = name(e);
    const box = [r.left, r.top, r.width, r.height].map(Math.round).join(',');
    if ((r.right > W + 1 || r.left < -1) && !scroller(e, 'x') && r.right > 0) out.off.push(`${n} [${box}] x`);
    else if ((r.bottom > H + 1 || r.top < -1) && !scroller(e, 'y') && !pageY) out.off.push(`${n} [${box}] y`);
    else if (cx >= 0 && cy >= 0 && cx < W && cy < H) {
      let clipped = false; for (const ax of ['x', 'y']) { const s = scroller(e, ax); if (s) { const q = s.getBoundingClientRect(); if (cx < q.left || cx > q.right || cy < q.top || cy > q.bottom) clipped = true; } }
      const t = document.elementFromPoint(cx, cy);
      if (!clipped && t && t !== e && !e.contains(t) && !t.contains(e) && !(e.labels && [...e.labels].some(l => l.contains(t)))) out.covered.push(`${n} [${box}] by ${name(t)}`);
    }
    const inline = e.tagName === 'A' && getComputedStyle(e).display === 'inline';
    const lab = e.labels && e.labels[0] ? e.labels[0].getBoundingClientRect() : r;
    if (!inline && Math.min(Math.max(r.width, lab.width), Math.max(r.height, lab.height)) < 24) out.small.push(`${n} [${box}]`);
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !/checkbox|radio|range|button|submit|color|file/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16) out.zoom.push(n);
  }
  const seen = new Set(), tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t; (t = tw.nextNode());) { const p = t.parentElement; if (!t.data.trim() || seen.has(p)) continue; seen.add(p); const fs = parseFloat(getComputedStyle(p).fontSize); if (fs < 10 && shown(p)) out.tiny.push(`${name(p)} ${fs}px`); }
  return out;
}

const pages = arg('page') ? arg('page').split(',') : PAGES;
const want = arg('size') ? arg('size').split(',') : null;
const sizes = SIZES.filter(s => !want || want.includes(`${s[0]}x${s[1]}`) || want.includes(s[3]));
const out = path.resolve(arg('out', path.join(WORK, 'screen-sweep')));
await mkdir(out, { recursive: true });
let base = arg('base'), srv = null;
if (!base) {
  const port = await new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
  srv = spawn(process.execPath, [path.join(ROOT, 'serve.js')], { cwd: ROOT, env: { ...process.env, OW_PORT: String(port), OW_NO_OPEN: '1' }, stdio: 'ignore' });
  base = `http://localhost:${port}/`; await sleep(1500);
}
const br = await launch({ windowSize: [1400, 900] }), all = [];
try {
  for (const pg of pages) for (const cls of ['phone', 'tablet', 'desktop']) {
    const list = sizes.filter(s => s[3] === cls); if (!list.length) continue;
    const p = await br.newPage(), errs = new Set(), touch = cls !== 'desktop';
    p.on('Runtime.exceptionThrown', e => errs.add((e.exceptionDetails.exception?.description || e.exceptionDetails.text).split('\n').slice(0, 2).join(' ')));
    p.on('Log.entryAdded', e => { if (e.entry.level === 'error' && /Content Security|Refused/.test(e.entry.text)) errs.add(e.entry.text.slice(0, 200)); });
    for (const d of ['Runtime', 'Log', 'Network', 'Page']) await p.send(d + '.enable');
    await p.send('Network.setBlockedURLs', { urls: BLOCK });
    const size = ([w, h, dpr]) => p.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: touch, screenWidth: w, screenHeight: h,
      screenOrientation: { type: w > h ? 'landscapePrimary' : 'portraitPrimary', angle: w > h ? 90 : 0 } });
    if (arg('init')) await p.send('Page.addScriptToEvaluateOnNewDocument', { source: arg('init') });
    await size(list[0]);
    if (touch) { await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await p.send('Emulation.setUserAgentOverride', { userAgent: PHONE_UA, platform: 'Android' }); }
    const loaded = p.waitFor('Page.loadEventFired', { timeoutMs: 60000 }).catch(() => { });
    await p.send('Page.navigate', { url: new URL(pg, base).href }); await loaded;
    await sleep(+arg('wait', /globe|solar|overwatch/.test(pg) ? 14000 : 2500));
    if (arg('eval')) { try { await p.eval(`(async()=>{${arg('eval')}})()`); } catch (e) { errs.add('--eval: ' + e.message); } }
    if (has('scroll')) await p.eval(`(async()=>{for(let y=0;y<document.body.scrollHeight;y+=600){scrollTo(0,y);await new Promise(r=>setTimeout(r,60));}scrollTo(0,0);})()`);
    for (const s of list) {
      await size(s); await sleep(+arg('settle', 900));
      const id = `${s[0]}x${s[1]}`; let m;
      try { m = await p.eval(`(${measure})()`); } catch (e) { m = { error: e.message }; }
      if (!has('no-shots')) { try { await writeFile(path.join(out, `${pg.replace(/\W+/g, '-')}_${id}.png`), await p.screenshotPng()); } catch (e) { m.shot = e.message; } }
      all.push({ page: pg, size: id, cls, ...m, errors: [...errs] });
      const n = k => (m[k] || []).length;
      console.log(`${pg} ${id}: overflow ${m.overflow ? m.overflow.by + (m.overflow.hidden ? ' (hidden)' : '') : 0}, off ${n('off')}, covered ${n('covered')}, small ${n('small')}, tiny ${n('tiny')}, zoom ${touch ? n('zoom') : '-'}, errors ${errs.size}${m.error ? ' ' + m.error : ''}`);
    }
    await p.close();
  }
} finally { await br.close(); srv?.kill(); await writeFile(path.join(out, 'sweep.json'), JSON.stringify(all, null, 1)); }
console.log('written: ' + out);
process.exit(0);
