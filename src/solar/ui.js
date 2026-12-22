// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// DOM side of the Solar System view: time controls, layer switches, labels, the details card (with a mission timeline
// and where the body is in Earth's sky), captions and the scale readout (search and share links: find.js). Everything that touches document lives here.
import * as THREE from 'three';
import { LY_AU } from '../core/units.js';
import { REAL_TIME, formatUtc } from '../core/time.js';
import { esc, viewWidth } from '../core/format.js';
import { fetchAsset } from '../core/assets.js';
import { skyPosition, skyPhrase, nearestConstellation, formatRaDec } from '../core/skyplace.js';
import { zoneCounts, zoneWords } from '../core/habitable.js';
import { PHONE, Sharpen } from './util.js';
import { bodies, byKey, layers, layer, layerOn, applyLayers, bodyVisible, phoneLayout } from './world.js';
import { BANDS, RUNGS, RUNG_SHORT } from './story.js';
import { FLIGHT } from '../core/motion.js';

const $ = s => document.querySelector(s);
const RATES = { '-6': -365.25, '-4': -1, '0': 0, '1': REAL_TIME, '4': 1, '5': 30.44, '6': 365.25 };
const RATE_TEXT = { '-6': '1 year per second, backwards', '-4': '1 day per second, backwards', '0': 'paused', '1': 'real time', '4': '1 day per second', '5': '1 month per second', '6': '1 year per second' };
/** The header clock always says UTC (a visitor in India is 5.5 h ahead of it); a phone, short of room, leaves out the year while it is this year. */
const headerDate = (jd, phone, year = new Date().getUTCFullYear()) => { const s = formatUtc(jd, { suffix: '' }); return s === '—' ? s : (phone && s.startsWith(year + '-') ? s.slice(5) : s) + ' UTC'; };

export function createUI({ camera, controls, clock, nav, story, small, deep, quality, exo }) {
  // ---- captions (a "locked" caption, from the tour or a button, isn't overwritten by scale-band captions)
  let capTimer = 0, capLock = 0;
  function caption(t, p, s, ms = 9000, lock = false) {
    if (lock) capLock = performance.now() + ms; else if (performance.now() < capLock) return;
    $('#capT').textContent = t; $('#capP').textContent = p; $('#capS').textContent = s || '';
    $('#cap').classList.remove('hide'); clearTimeout(capTimer); capTimer = setTimeout(() => $('#cap').classList.add('hide'), PHONE && !lock ? Math.min(ms, 6000) : ms);
  }

  // ---- time
  const rateBtns = [...document.querySelectorAll('#time [data-rate]')];
  let syncedRate = NaN;
  function syncRate() {
    if (clock.rate === syncedRate) return;   // called five times a second by frame(): nothing to write unless it changed
    syncedRate = clock.rate;
    const k = Object.keys(RATES).find(x => RATES[x] === clock.rate);
    rateBtns.forEach(b => b.classList.toggle('on', b.dataset.rate === k));
    $('#tRate').textContent = k !== undefined ? RATE_TEXT[k] : Math.round(clock.rate * 86400).toLocaleString('en-US') + '× speed';   // a rate set by the globe
  }
  document.querySelectorAll('#time [data-rate]').forEach(b => { b.onclick = () => { clock.setRate(RATES[b.dataset.rate]); syncRate(); }; });
  $('#now').onclick = () => { clock.goLive(); syncRate(); };

  // ---- layers: the buttons are built once (again only when the set of layers or graphics levels changes) and then
  // updated in place, so a layer switched with Enter or Space keeps the keyboard focus, and a screen reader its place
  const FAILED_TITLE = 'This data did not load (network). Reload the page to try again.';
  function layerItems() {
    const items = layers.map(l => ({ key: 'id', id: l.id, name: l.name, c: l.c, sub: !!l.sub, on: !!l.on,
      n: l.failed ? 'not loaded' : l.n ? l.n.toLocaleString('en-US') : '', title: l.failed ? (l.retry || FAILED_TITLE) : '' }));
    if (!quality) return items;
    const auto = quality.chosen === 'auto', opts = [['auto', `Auto (${quality.LEVELS[quality.level].name.toLowerCase()})`], ...Object.entries(quality.LEVELS).map(([id, q]) => [id, q.name])];
    return [...items, { head: 'Graphics' }, ...opts.map(([id, name]) => ({ key: 'q', id, name, c: '#e6edf3', sub: true, on: auto ? id === 'auto' : id === quality.chosen, n: '', title: '' }))];
  }
  const lyKey = it => it.key + ':' + it.id;
  let lyButtons = new Map(), lyShape = '';
  function layerButton(it) {
    const b = document.createElement('button'), t = document.createElement('span');
    b.className = 'ly' + (it.sub ? ' sub' : ''); b.dataset[it.key] = it.id; b.style.setProperty('--c', it.c); t.className = 't';
    b.append(document.createElement('i'), t);
    b.onclick = it.key === 'q' ? () => { quality.choose(it.id); renderLayers(); } : () => { const l = layer(it.id); l.on = !l.on; applyLayers(); renderLayers(); };
    return b;
  }
  function renderLayers() {
    const box = $('#lys'), items = layerItems(), shape = items.map(it => it.head ? '#' + it.head : lyKey(it)).join('|');
    if (shape !== lyShape) {   // first time, or a layer or level was added: build, keeping the focused button focused
      const had = [...lyButtons].find(([, b]) => b === document.activeElement)?.[0];
      lyButtons = new Map(); lyShape = shape;
      box.replaceChildren(...items.map(it => {
        if (it.head) { const h = document.createElement('div'); h.className = 'qh'; h.textContent = it.head; return h; }
        const b = layerButton(it); lyButtons.set(lyKey(it), b); return b;
      }));
      if (had && lyButtons.has(had)) lyButtons.get(had).focus({ preventScroll: true });
    }
    for (const it of items) {
      const b = !it.head && lyButtons.get(lyKey(it)); if (!b) continue;
      b.classList.toggle('off', !it.on); b.setAttribute('aria-pressed', String(it.on));
      const t = b.querySelector('.t'); if (t.textContent !== it.name) t.textContent = it.name;
      let n = b.querySelector('.n');
      if (it.n && !n) { n = document.createElement('span'); n.className = 'n'; b.append(n); }
      if (n && !it.n) n.remove(); else if (n && n.textContent !== it.n) n.textContent = it.n;
      if (it.title) b.title = it.title; else b.removeAttribute('title');
    }
  }
  // phones (and the globe's embed at phone width) hide the credits line: the menu's Credits button opens it as a sheet
  const credits = $('#credits'), creditsBtn = $('#bCredits');
  const showCredits = on => {
    if (!credits || !creditsBtn) return;
    credits.classList.toggle('open', on); creditsBtn.setAttribute('aria-expanded', String(on));
    if (on) { $('#dock').classList.remove('open'); $('#creditsX').focus({ preventScroll: true }); }
  };
  $('#menuBtn').onclick = () => { if ($('#dock').classList.toggle('open')) showCredits(false); };   // the sheet would cover the menu
  if (credits && creditsBtn) {
    creditsBtn.onclick = () => showCredits(!credits.classList.contains('open'));
    // the X goes away: focus to the menu button (phones), or on a desktop, where that is hidden, the Credits button; not <body>
    const focusBack = () => { const m = $('#menuBtn'); (m.offsetParent ? m : creditsBtn).focus(); };
    $('#creditsX').onclick = () => { showCredits(false); focusBack(); };
    credits.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); showCredits(false); focusBack(); } });
    credits.addEventListener('click', e => { if (!credits.classList.contains('open') && !e.target.closest('a')) showCredits(true); });   // desktop: the two-line note opens in full
  }

  // ---- buttons
  const tourLabel = on => { $('#bTour').innerHTML = on ? '<b>■</b> Stop the tour' : '<b>▶</b> Guided tour: Earth to Andromeda'; syncRate(); };
  /** Phones: the menu and whatever else is open lie over the view and its captions, which is what these buttons are for. */
  function clearPhone() {
    if (!phoneLayout()) return;
    $('#dock').classList.remove('open'); closeSheets(); showCard(null);
  }
  /** The list, Under the hood and the credits sheet, which share the card's place on a phone. */
  function closeSheets() {
    if ($('#list') && $('#list').style.display !== 'none') $('#listX').click();
    if ($('#nerd') && !$('#nerd').hidden) $('#nerd .x').click();
    if (credits?.classList.contains('open')) showCredits(false);
  }
  $('#bTour').onclick = () => { if (story.tour.on) { story.stopTour(); return; } clearPhone(); story.startTour(); };
  $('#bPulse').onclick = () => { clearPhone(); story.startPulse(); };
  $('#bAlign').onclick = () => { clearPhone(); story.findAlignment(); syncRate(); };
  $('#rungs').innerHTML = RUNGS.map(([label], i) => `<button class="rung" data-i="${i}">${RUNG_SHORT[label] || label}</button>`).join('');
  document.querySelectorAll('.rung').forEach(b => { b.onclick = () => { story.stopTour(); const [, k, d] = RUNGS[+b.dataset.i]; nav.focusOn(byKey[k] || byKey.sun, d, k === 'gc' ? FLIGHT.far : FLIGHT.rung, false); }; });

  // ---- details card: the static part (title, fact, timeline, buttons) is drawn once per body; the numbers every second
  $('#cap').addEventListener('click', () => $('#cap').classList.add('hide'));
  let figures = null, figuresAsked = false, onShare = () => {}, cardRows = '', cardTl = '';
  const needFigures = () => { if (figuresAsked) return; figuresAsked = true; fetchAsset('data/constellations.json', 'json').then(d => { figures = d.figures; }, () => {}); };
  /** "In Earth's sky" rows for a Solar System body: when to look and among which stars. */
  function skyRows(b) {
    const E = byKey.earth;
    if (!E || b === E || b.key === 'sun' || b.fixed || b.event || b.launched === false || b.kind === 'light delay' || b.pos.length() > 2e4) return [];   // events (eclipses.js) say where they are seen
    if (b.kind === 'moon' && b.key !== 'moon' && b.parent && byKey[b.parent]) return [];   // moons of other planets: see the planet
    needFigures();
    const sp = skyPosition(b.pos, E.pos), c = figures && nearestConstellation(sp.ra, sp.dec, figures);
    return [["In Earth's sky", skyPhrase(sp) + (c ? ` · near ${c.name}` : '')], ['Direction', formatRaDec(sp) + ` · ${Math.round(sp.elong)}° from the Sun`]];
  }
  function rowsHtml(b) { return [...(b.info ? b.info() : []), ...skyRows(b)].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join(''); }
  /** Days for a mission or a comet; an eclipse's contacts are minutes apart, so with the time. */
  function timelineHtml(b) {
    const ev = b.timeline ? b.timeline() : null; if (!ev || !ev.length) return '';
    return `<h3>Timeline</h3><ol class="tl">${ev.map(e => `<li data-jd="${+e[0]}"><button title="Set the clock to this moment (paused)"><b>${esc(b.event ? formatUtc(e[0]) : formatUtc(e[0]).slice(0, 10))}</b> ${esc(e[1])}</button></li>`).join('')}</ol>`;
  }
  function markTimeline() {
    const items = document.querySelectorAll('#cardB .tl li'); let nextSet = false;
    items.forEach(li => { const past = +li.dataset.jd <= clock.jd; li.classList.toggle('past', past); li.classList.toggle('next', !past && !nextSet); if (!past) nextSet = true; });
  }
  /** A timeline built around the clock (a craft's perijoves, a comet's perihelia) has moved on: redraw it, and only then,
   *  keeping the reader's place (the scroll, the row the keyboard is on). */
  function refreshTimeline(b) {
    const html = timelineHtml(b); if (html === cardTl) return;
    cardTl = html;
    const box = $('#card'), top = box.scrollTop, had = document.activeElement?.closest?.('#cardTl li')?.dataset.jd;
    $('#cardTl').innerHTML = html;
    box.scrollTop = top;
    if (had) $(`#cardTl li[data-jd="${had}"] button`)?.focus({ preventScroll: true });
  }
  function showCard(b) {
    if (b && PHONE) $('#cap').classList.add('hide');
    if (!b) { $('#card').style.display = 'none'; delete $('#card').dataset.key; return; }
    // the live numbers each second: rewritten only when they changed (a rewrite relays the card out)
    if ($('#card').dataset.key === b.key && $('#card').style.display !== 'none') { const html = rowsHtml(b); if (html !== cardRows) { cardRows = html; $('#cardDl').innerHTML = html; } refreshTimeline(b); markTimeline(); return; }
    if (phoneLayout()) closeSheets();   // phones: the list, Under the hood and the credits sheet sit where the card opens, and over it: a new card closes them
    cardRows = rowsHtml(b);
    $('#cardB').innerHTML = `<div class="k">${esc(b.kind)}</div><h2>${esc(b.fullName || b.name)}</h2><dl id="cardDl">${cardRows}</dl>${b.fact ? `<p>${esc(b.fact)}</p>` : ''}
      <div id="cardTl">${cardTl = timelineHtml(b)}</div>
      <div class="row">${b.key === 'earth' ? '<a class="btn" href="globe.html">Land on Earth: 3D globe</a>' : ''}<button class="btn" data-share>Share this view</button></div>`;
    const card = $('#card'), opening = card.style.display === 'none' || !card.style.display;
    card.style.display = 'block'; card.dataset.key = b.key; markTimeline();
    card.classList.remove('in'); if (opening) { void card.offsetWidth; card.classList.add('in'); }   // a fresh card fades in (solar.html; none with reduced motion)
    $('#cardB [data-share]').onclick = async e => {   // said on the button too: a phone's card covers the caption
      const btn = e.currentTarget, ok = await onShare();
      if (ok === true) { btn.textContent = 'Link copied'; setTimeout(() => { btn.textContent = 'Share this view'; }, 2000); }
      else if (ok) { const f = document.createElement('input'); f.readOnly = true; f.value = ok; f.setAttribute('aria-label', 'Link to this view'); f.style.cssText = 'width:100%;font-size:16px'; btn.replaceWith(f); f.select(); }
    };
  }
  $('#cardX').onclick = () => showCard(null);
  $('#follow').onclick = () => nav.release();
  // a timeline row sets the clock (one listener: the rows are redrawn as the clock moves)
  $('#cardB').addEventListener('click', e => { const li = e.target.closest('.tl li'); if (!li) return; story.stopTour(); clock.setJd(+li.dataset.jd); clock.setRate(0); syncRate(); markTimeline(); });
  $('#cardB').addEventListener('click', e => { const a = e.target.closest('a[href="globe.html"]'); if (a && window.OOSS?.embed?.active !== undefined && document.body.classList.contains('embedded')) { e.preventDefault(); window.OOSS.embed.goToEarth(); } });
  setInterval(() => { // live numbers, unless the reader is selecting text
    const k = $('#card').dataset.key, sel = getSelection();
    if (k && byKey[k] && $('#card').style.display !== 'none' && (!sel || sel.isCollapsed)) showCard(byKey[k]);
  }, 1000);

  // ---- labels: an element only once a body is first labelled (most of the ~300 bodies never are), and style writes only
  // when something changed: a write per label per frame, shown or not, was most of this view's main-thread time
  const labelsEl = $('#labels'), els = new Map(), v = new THREE.Vector3(), S2 = [0, 0];
  /** Screen position of p in CSS pixels, written into out [x, y] (null behind the camera). */
  const screenOf = (p, out = [0, 0]) => { v.copy(p).project(camera); if (v.z > 1 || v.z < -1) return null; out[0] = (v.x + 1) / 2 * innerWidth; out[1] = (1 - v.y) / 2 * innerHeight; return out; };
  /** A body's label: { el, b, x, y (its corner), t (the transform last written), on (shown) }. It takes no pointer events
   *  (solar.html .lbl): a drag, pinch or wheel begun on it goes to the view, and labelAt() below finds it for a click. */
  function labelFor(b) {
    let L = els.get(b.key); if (L) return L;
    const el = document.createElement('div'); el.className = 'lbl' + (b.big ? ' big' : ''); el.textContent = b.name; el.style.setProperty('--lc', b.color); el.style.display = 'none';
    labelsEl.appendChild(el);
    L = { el, b, x: 0, y: 0, t: '', on: false }; els.set(b.key, L); return L;
  }
  const hide = L => { if (L.on) { L.on = false; L.el.style.display = 'none'; } };
  let lastRank = 0, lastSweep = 0;
  function labelShown(b, camSun, camFocus) {
    if (!layerOn('labels') || !bodyVisible(b) || b.launched === false || b.event) return false;   // an eclipse or occultation sits on the Earth or Moon, which have labels
    if (b.star) return camSun > 0.3 * LY_AU && b.vis;                              // the brightest few, once out among them
    if (b.here) return camSun > 30 * LY_AU;
    if (b.bubble) return camSun > 12 * LY_AU && camSun < 3000 * LY_AU;               // the radio bubble
    if (b.exoPlanet) return camera.position.distanceTo(b.pos) < 3;                   // planets of the system you are in
    if (b.exo) return b === nav.focus || (camSun > 2 * LY_AU && camSun < 2e4 * LY_AU);  // labelled planetary systems
    if (b.web) return camSun > 2.5e7 * LY_AU;                                    // galaxy clusters
    if (b.far) return (camSun > 3000 * LY_AU || (b.key === 'gc' && camSun > 800 * LY_AU)) && camSun < 4e7 * LY_AU;
    if (b.key === 'sun') return camSun < 30 * LY_AU;
    if (b.kind === 'moon') return b.parent ? !!byKey[b.parent] && camera.position.distanceTo(byKey[b.parent].pos) < b.near : camera.position.distanceTo(byKey.earth.pos) < 0.05;
    if (b.kind === 'planet') return camSun < 3000;
    return camSun < 600 && (b === nav.focus || camera.position.distanceTo(b.pos) < Math.max(10 * camFocus, 3));  // close in: none from far behind
  }
  let taken = new Float64Array(256), nTaken = 0;   // screen spots already labelled this frame (x, y pairs)
  const crowded = (x, y) => { for (let i = 0; i < nTaken; i += 2) if (Math.abs(taken[i] - x) < 60 && Math.abs(taken[i + 1] - y) < 14) return true; return false; };
  function updateLabels(camSun, camFocus) {
    if (camSun > 0.3 * LY_AU && performance.now() - lastRank > 400) { lastRank = performance.now(); deep.rankStars(camSun); }   // star labels show only out there
    nTaken = 0;
    for (const b of bodies) {
      let s = labelShown(b, camSun, camFocus) ? screenOf(b.pos, S2) : null;
      if (s && b !== nav.focus && crowded(s[0], s[1])) s = null;
      if (!s || s[0] < -50 || s[1] < -20 || s[0] > innerWidth + 50 || s[1] > innerHeight + 20) { const L = els.get(b.key); if (L) hide(L); continue; }
      const L = labelFor(b); if (L.el.textContent !== b.name) L.el.textContent = b.name;   // a few names change (the light-delay ghost)
      if (nTaken + 2 > taken.length) { const t = new Float64Array(taken.length * 2); t.set(taken); taken = t; }
      taken[nTaken++] = s[0]; taken[nTaken++] = s[1];
      const t = `translate(${(s[0] + 9).toFixed(1)}px, ${(s[1] - 7).toFixed(1)}px)`;
      L.b = b; L.x = s[0] + 9; L.y = s[1] - 7;
      if (L.t !== t) { L.t = t; L.el.style.transform = t; }
      if (!L.on) { L.on = true; L.el.style.display = ''; }
    }
    if (performance.now() - lastSweep > 250) { lastSweep = performance.now(); for (const [key, L] of els) if (!byKey[key]) { L.el.remove(); els.delete(key); } }   // a replaced picked asteroid, an exoplanet system left
  }

  // ---- picking
  let downAt = null, hoverAt = null, hovered = null;
  const canvas = $('#c');
  /** The label whose text is under a point (the last drawn is on top), or null. */
  function labelAt(x, y) {
    let hit = null;
    for (const L of els.values()) if (L.on && x >= L.x && y >= L.y - 2 && y <= L.y + L.el.offsetHeight + 2 && x <= L.x + L.el.offsetWidth) hit = L;
    return hit;
  }
  // a mouse over a label: the hand and a brighter name, looked up at most once a frame (updateHover, below)
  canvas.addEventListener('pointermove', e => { hoverAt = e.pointerType === 'mouse' && !e.buttons ? [e.clientX, e.clientY] : null; });
  canvas.addEventListener('pointerleave', () => { hoverAt = [-1, -1]; });
  function updateHover() {
    if (!hoverAt) return;
    const L = labelAt(hoverAt[0], hoverAt[1]); hoverAt = null; if (L === hovered) return;
    hovered?.el.classList.remove('hov'); L?.el.classList.add('hov'); hovered = L; canvas.style.cursor = L ? 'pointer' : '';
  }
  canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; story.stopTour(); });
  canvas.addEventListener('pointerup', e => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
    let best = labelAt(e.clientX, e.clientY)?.b || null, bd = 18;
    if (!best) for (const b of bodies) {
      // a hidden label still picks a body whose globe covers a pixel (every planet has a mesh from the start, so not
      // the planets far out: from light-years away a click near the Sun picks the Sun)
      if (!bodyVisible(b) || (!els.get(b.key)?.on && !(b.mesh && b.mesh.visible && Sharpen.px(b) > 1))) continue;
      const s = screenOf(b.pos); if (!s) continue;
      const d = Math.hypot(s[0] - e.clientX, s[1] - e.clientY); if (d < bd) { bd = d; best = b; }
    }
    if (!best && layerOn('asteroids') && camera.position.length() < 200) best = small.pickAsteroid(e.clientX, e.clientY, clock.jd, screenOf);
    if (best) nav.focusOn(best);
  });

  // ---- search: find.js

  // ---- per frame: date, scale readout, band caption, ladder highlight, labels
  // the header's bottom edge (the "Riding with" pill sits under it), measured when it changes size, not every frame:
  // reading it right after a text write forced a layout per frame
  let lastDate = 0, shownDate = '', band = -1, started = false, topBottom = 0, chipBlocked = false, lastDist = '', litBand = null, followOn = null;
  const rungEls = [...document.querySelectorAll('.rung')], followEl = $('#follow');
  // --top-b hands it to solar.html, whose panels start below it however many rows it has
  const measureTop = () => { topBottom = $('#top').getBoundingClientRect().bottom; document.documentElement.style.setProperty('--top-b', Math.ceil(topBottom) + 'px'); measureChip(); };
  /** Phones: the "Riding with" pill gives way to a card, list or menu that reaches up to it (it would cover their title or
   *  Close button), and to the ladder bar on a very short screen. Measured when one of them changes size, not every frame. */
  const panels = [$('#card'), $('#list'), $('#dock'), $('#credits'), $('#band')];
  function measureChip() {
    const w = followEl.offsetWidth, l = (innerWidth - w) / 2, end = topBottom + 12 + followEl.offsetHeight;
    chipBlocked = phoneLayout() && panels.some(p => p.offsetWidth && p.offsetTop < end && (p.id === 'band' || (p.offsetLeft < l + w && p.offsetLeft + p.offsetWidth > l)));
    followEl.style.visibility = chipBlocked ? 'hidden' : '';
  }
  // in the next frame, not inside the observer: --top-b resizes the panels it watches, and Safari reports that as an
  // error ("ResizeObserver loop…"), which this page would show
  let measureAsked = 0;
  const measureSoon = () => { measureAsked ||= requestAnimationFrame(() => { measureAsked = 0; measureTop(); }); };
  const watcher = window.ResizeObserver ? new ResizeObserver(measureSoon) : null;
  for (const p of [...panels, followEl]) watcher?.observe(p);
  const watchPanel = p => { panels.push(p); watcher?.observe(p); };   // Under the hood, made after this
  measureTop(); addEventListener('resize', measureTop);
  watcher?.observe($('#top'));   // it wraps to more rows as its text changes
  function frame({ camSun, camFocus }) {
    if (performance.now() - lastDate > 200) { lastDate = performance.now(); const d = headerDate(clock.jd, PHONE); if (d !== shownDate) { shownDate = d; $('#tDate').textContent = d; } syncRate(); }
    const dist = 'View ' + viewWidth(2 * camFocus * Math.tan(camera.fov * Math.PI / 360) * camera.aspect) + ' wide';
    if (dist !== lastDist) { lastDist = dist; $('#sDist').textContent = dist; }
    const f = nav.focus || byKey.sun, close = camFocus < 0.05 && f.key !== 'earth' && f.key !== 'moon';   // close in, name the body instead
    const inSystem = exo && exo.X.built && camera.position.distanceTo(exo.X.built.hostPos) < 30;   // inside another star's system
    const bi = close ? -2 : inSystem ? -3 : BANDS.findIndex(b => camSun < b[0]);
    if (bi !== band || (close && $('#sName').textContent !== f.name)) {
      band = bi;
      if (close) $('#sName').textContent = f.name;
      else if (inSystem) {
        const s = exo.X.built.s, nm = byKey['exo:' + s.host]?.name || s.host;   // Kepler-90, not the archive's KOI-351
        // both zones, as the card counts them (core/habitable.js): "3 (1 in the habitable zone, 2 more in the optimistic zone)"
        const n = s.pl.length, z = zoneCounts(s), zw = zoneWords(s).slice(String(n).length);
        $('#sName').textContent = 'Other worlds';
        if (started && !story.tour.on && !story.pulse.on) caption(nm + ': another solar system', `${n} known planet${n > 1 ? 's' : ''}${zw}, ${Math.round(s.ly)} light-years from us.${z.habitable || z.optimistic ? ' The green bands are its habitable zones (the fainter one is the optimistic zone).' : ''} They move with the clock; speed it up to watch them orbit.`, 'From the NASA Exoplanet Archive.');
      } else { const B = BANDS[bi]; $('#sName').textContent = B[1]; if (started && !story.tour.on && !story.pulse.on) caption(B[2], B[3], B[4]); }
    }
    if (bi !== litBand) { litBand = bi; rungEls.forEach((r, i) => r.classList.toggle('on', bi === -3 ? RUNGS[i][0] === 'Other worlds' : bi >= 0 && RUNGS[i][0] === BANDS[bi][1])); }
    const name = (nav.focus || byKey.sun).name, show = !nav.free && !!nav.focus && !(document.body.classList.contains('embedded') && nav.focus.key === 'earth'), top = show ? Math.round(topBottom + 8) + 'px' : '';
    if (show !== followOn) { followOn = show; followEl.style.display = show ? '' : 'none'; }
    if (show && followEl.style.top !== top) followEl.style.top = top;   // under the header, which wraps to rows on a phone
    if (show && followEl.dataset.n !== name) { followEl.dataset.n = name; $('#followN').textContent = name; }
    updateLabels(camSun, camFocus); updateHover();
  }

  renderLayers(); syncRate();
  return { caption, showCard, renderLayers, tourLabel, frame, watchPanel, start() { started = true; }, set onShare(fn) { onShare = fn; } };
}
