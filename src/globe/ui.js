// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// Globe UI: stats, the altitude band and presets, hover tips, the details card, keyboard, and model lighting.
import { C, $, compact, esc, fmt, setText } from './env.js';
import { viewer, scene, camera, ctrl, airPts, airIcons, orbitLines, camHeight } from './viewer.js';
import { L } from './layers.js';
import { state, hooks } from './state.js';
import { Follow, release } from './follow.js';
import { Sats, SatModels } from './satellites.js';
import { Air, AirModels } from './aircraft.js';
import { Quakes } from './quakes.js';
import { Country } from './country.js';
import { sunlitView, moonPosition, showPlaceNames } from './earth.js';
import { Time } from './time.js';
import { explainSat } from '../core/explain.js';
import { Crew } from './crew.js';
import { pickAt } from './pick.js';
import { provBlock } from '../core/liveprov.js';
import { cardOwners } from '../core/cardowners.js';

// ---- stats + altitude band
export function updateStats() {
  const { air, mil } = Air.counts(), heard = Air.answered;   // — until a feed has answered (on the website, none can: no 0 posing as data)
  setText($('#sAir'), heard.air ? fmt(air) : '—'); setText($('#sMil'), heard.mil ? fmt(mil) : '—');
  let sats = 0; for (const s of Sats.list) if (L[s.layer].on && !s.gone) sats++;   // counted, not filtered into an 18,000-long array
  setText($('#sSat'), fmt(sats)); setText($('#sQk'), Quakes.answered ? fmt(Quakes.list.length) : '—');
}
// ---- time bar
const flyDeg = (lon, lat, h, pitch) => flyTo(lon, lat, h, pitch);
const NARROW = matchMedia('(max-width: 480px)');
const RATE_TEXT = { '-3600': '1 h/s backwards', 0: 'paused', 1: 'live', 60: '1 min/s', 600: '10 min/s', 3600: '1 h/s' };
function syncTime() {
  const ms = Time.nowMs(), k = Time.live ? 1 : Time.rate;
  const iso = new Date(ms).toISOString();
  setText($('#tNow'), iso.slice(NARROW.matches && iso.slice(0, 4) === String(new Date().getUTCFullYear()) ? 5 : 0, 16).replace('T', ' ') + ' UTC');   // phones: MM-DD hh:mm UTC (the year only when it is another one, never no zone)
  $('#tNow').classList.toggle('off', Time.offLive());   // phones hide the words below it: the colour says it is not live
  const mode = Time.live ? 'live' : Time.offLive() ? (k === 1 ? 'real speed' : RATE_TEXT[k] || k + '×') + ' · not live' : RATE_TEXT[k] || k + '×';
  setText($('#tMode'), mode); $('#tMode').classList.toggle('off', Time.offLive());
  for (const b of RATES) b.classList.toggle('on', +b.dataset.rate === (Time.live ? 1 : Time.rate));
}
const RATES = [...document.querySelectorAll('#timebar [data-rate]')];
document.querySelectorAll('#timebar [data-rate]').forEach(b => { b.onclick = () => Time.setRate(+b.dataset.rate); });
$('#tLive').onclick = () => Time.goLive();
Time.onChange(syncTime); setInterval(syncTime, 500); syncTime();
const BANDS = [[1.0e8, 'Cislunar'], [3.0e7, 'Deep space'], [8.0e6, 'High orbit'], [1.2e6, 'Low orbit'], [1.5e5, 'Airspace'], [8.0e3, 'Region'], [-Infinity, 'Street']];
export function updateBand() {
  const h = camHeight(), name = (BANDS.find(([min]) => h >= min) || BANDS[BANDS.length - 1])[1];
  setText($('#bandName'), name);
  setText($('#bandAlt'), h > 1e6 ? fmt(h / 1000) + ' km above Earth' : h > 1e4 ? fmt(h / 1000) + ' km' : fmt(h) + ' m');
  showPlaceNames(L.labels.on && h < 3.0e6);
  // Air.update writes only the plane collections that can draw from this height: one it skipped stays hidden (its
  // positions are old), and crossing into its band runs a pass now rather than at the next tick
  if (!state.weather && ((h > Air.PTS_H && !Air.ptsFresh) || (h < Air.ICON_H && !Air.iconsFresh))) Air.update(Date.now());
  airPts.show = !state.weather && Air.ptsFresh;
  airIcons.show = h > 6.0e4 && !state.weather && Air.iconsFresh;   // from low down, flat top-down icons near the horizon look like upright cards; models cover it
}
camera.percentageChanged = 0.02; camera.changed.addEventListener(updateBand);
setInterval(updateBand, 250);   // lookAt/follow moves don't always raise camera.changed

// ---- presets
function flyTo(lon, lat, h, pitchDeg) { if (!Number.isFinite(lon) || !Number.isFinite(lat)) return; release(); camera.flyTo({ destination: C.Cartesian3.fromDegrees(lon, lat, h), orientation: { heading: 0, pitch: C.Math.toRadians(pitchDeg), roll: 0 }, duration: 3 }); }
export const PRESETS = {
  ground: () => flyDeg(-0.1278, 51.495, 3500, -45),
  air: () => flyDeg(2.5, 46, 1.4e6, -70),
  earth: () => { const [lon, lat] = sunlitView(); flyDeg(lon, lat, 2.0e7, -90); },
  geo: () => flyDeg(-40, 0, 1.6e8, -90),
  moon: () => {
    release();
    camera.flyToBoundingSphere(new C.BoundingSphere(moonPosition(), 1737400), { offset: new C.HeadingPitchRange(0, -0.15, 9.0e6), duration: 4.5,
      complete: () => { camera.lookAt(moonPosition(), new C.HeadingPitchRange(camera.heading, camera.pitch, C.Cartesian3.distance(camera.positionWC, moonPosition()))); state.lookingAtMoon = true; } });
  },
};
$('#band').addEventListener('click', e => {
  const b = e.target.closest('[data-go]'); if (!b) return;
  if (/^(geo|moon)$/.test(b.dataset.go)) hooks.closeTime?.();   // seen mid-screen, where the time travel panel is (the chosen time stays)
  document.querySelectorAll('.go').forEach(x => x.classList.toggle('on', x === b));
  if (compact() && /^(ground|air|earth|geo|moon)$/.test(b.dataset.go)) closeCard();   // a phone's card would lie over the place
  PRESETS[b.dataset.go]();
});
// the destinations scroll sideways where they don't fit (most laptop widths): a mouse wheel scrolls them, and the edge
// fades show only on a side with more to see. Reads in the scroll event, class writes only on change.
{
  const gos = $('#bandGos');
  if (gos) {
    const edges = () => {
      const max = gos.scrollWidth - gos.clientWidth;
      gos.classList.toggle('at-start', gos.scrollLeft <= 1); gos.classList.toggle('at-end', gos.scrollLeft >= max - 1);
    };
    gos.addEventListener('scroll', edges, { passive: true });
    gos.addEventListener('wheel', e => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || gos.scrollWidth <= gos.clientWidth) return;
      gos.scrollLeft += e.deltaY; e.preventDefault();
    }, { passive: false });
    addEventListener('resize', edges, { passive: true }); requestAnimationFrame(edges);
    if (document.fonts) document.fonts.ready.then(edges);   // the display font changes the strip's width
  }
}
hooks.clearPresets = () => $('#band').querySelectorAll('.go').forEach(x => x.classList.remove('on'));

// ---- picking: hover tip + details card
const handler = new C.ScreenSpaceEventHandler(scene.canvas);
// points carry the object as their id; model entities carry .sat / .air
// fingers are wide and dots are a few pixels: a touch picks within a 28 px wide square, the mouse within 3 px (pick.js)
let touchInput = matchMedia('(pointer: coarse)').matches;
// a hover pick draws the whole scene again into the pick buffer and stalls on readPixels, so the mouse picks only once it
// rests (80 ms after the last move), never while a button is held (a drag) or the camera moves; movement hides the tip
let held = false, camMoving = false, hoverAt = null, hoverTimer = 0;
function hideTip() { clearTimeout(hoverTimer); hoverTimer = 0; $('#hover').style.display = 'none'; scene.canvas.style.cursor = ''; }
scene.canvas.addEventListener('pointerdown', e => { touchInput = e.pointerType !== 'mouse'; held = true; hideTip(); }, true);
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => {   // released anywhere, not just over the canvas
  held = e.buttons !== 0;
  if (!held && hoverAt && !touchInput) { clearTimeout(hoverTimer); hoverTimer = setTimeout(hoverPick, 80); }   // a click with no move or camera motion: tip again
}, true);
addEventListener('blur', () => { held = false; });
scene.canvas.addEventListener('pointerleave', () => { hoverAt = null; hideTip(); });
camera.moveStart.addEventListener(() => { camMoving = true; hideTip(); });
camera.moveEnd.addEventListener(() => { camMoving = false; clearTimeout(hoverTimer); if (hoverAt && !touchInput) hoverTimer = setTimeout(hoverPick, 80); });
// dots and icons are picked on the CPU from their screen positions, models and entities by scene.pick with the dots hidden
// (pick.js: a GPU pick with every satellite drawn was a 27 s freeze); hover scene picks back off while they are slow, and
// are off altogether when WebGL is drawn in software, where one still takes tens of seconds
function pickObj(pos, r = touchInput ? 28 : 3, hover = false) { return pickAt(pos, r, { hover, touch: touchInput }); }
/** The hover tip for anything pickable (voice.js reads it aloud too). */
export function tipFor(o) {
  if (o.kind === 'sat') return `${o.name} · ${L[o.layer].name.split(' (')[0]}`;
  if (o.kind === 'air') return `${o.flight || o.hex} · ${o.ground ? 'on ground' : fmt((o.alt || 0) / 0.3048) + ' ft'}${o.mil ? ' · military' : ''}`;
  if (o.kind === 'launch') return `🚀 ${o.rocket} · ${o.mission}`;
  if (o.kind === 'quake') return `M${o.mag.toFixed(1)} · ${o.place}`;
  if (o.kind === 'volcano') return `${o.name}${o.elevationM ? ' · ' + fmt(o.elevationM) + ' m' : ''}`;
  if (o.kind === 'company') return `${o.name} · ${fmt(o.employees)} employees`;
  if (o.kind === 'lighthouse') return `${o.name || 'Lighthouse'}${o.heightM ? ' · ' + fmt(o.heightM) + ' m' : ''}`;
  if (o.kind === 'airport') return `${o.iata || o.icao} · ${o.name}`;
  return typeof o.tip === 'function' ? o.tip() : '';   // layers in their own modules (transit, radio…) describe themselves
}
function hoverPick() {
  hoverTimer = 0;
  if (!hoverAt || touchInput || held || (camMoving && !Follow.obj && ctrl.enableInputs)) return;   // following and scripted cameras (tower, chase, fly-through) move every frame: still tip then
  const o = pickObj(hoverAt, 3, true), t = $('#hover'), text = o ? tipFor(o) : '';
  if (!text) { hideTip(); return; }   // nothing there, or something with nothing to say: no empty pill
  // moved by transform (a compositor move), not left/top (a layout each time)
  t.textContent = text; t.style.transform = `translate3d(${Math.round(hoverAt.x + 14)}px,${Math.round(hoverAt.y + 12)}px,0)`; t.style.display = 'block'; scene.canvas.style.cursor = 'pointer';
}
handler.setInputAction(m => {
  if (touchInput) return;   // no hover tips from a finger: they stayed on screen after the touch
  hoverAt = C.Cartesian2.clone(m.endPosition, hoverAt); hideTip();
  if (!held) hoverTimer = setTimeout(hoverPick, 80);
}, C.ScreenSpaceEventType.MOUSE_MOVE);
let clickNo = 0;
handler.setInputAction(c => {
  if (state.lookup || state.picking) return;   // look-up mode names what you tap itself; directions may be picking a point
  const o = pickObj(c.position), n = ++clickNo;
  if (o) { select(o); return; }
  // nothing under the cursor: the country under it, if the click landed on the Earth
  const p = camera.pickEllipsoid(c.position, scene.globe.ellipsoid);
  if (!p) { closeCard(); return; }
  const g = C.Cartographic.fromCartesian(p);
  Country.at(C.Math.toDegrees(g.longitude), C.Math.toDegrees(g.latitude)).then(k => { if (n !== clickNo) return; if (k) select(k); else if (!hooks.seaAt?.(C.Math.toDegrees(g.longitude), C.Math.toDegrees(g.latitude))) closeCard(); }).catch(() => { if (n === clickNo) closeCard(); });
}, C.ScreenSpaceEventType.LEFT_CLICK);
// double-click a satellite or aircraft to follow it (replaces Cesium's default entity tracking)
viewer.screenSpaceEventHandler.removeInputAction(C.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
viewer.screenSpaceEventHandler.removeInputAction(C.ScreenSpaceEventType.LEFT_CLICK);   // the Viewer's own entity selection: a second full scene pick on every click, for a selectedEntity nothing reads
handler.setInputAction(c => {
  if (state.lookup || state.picking) return;   // following would fight look-up's camera; while picking (directions, measuring) a double-click is theirs
  const o = pickObj(c.position); if (!o) return;
  if (o.kind === 'sat') { select(o); SatModels.follow(o); } else if (o.kind === 'air') { select(o); AirModels.follow(o); }
}, C.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);

const row = (k, v) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`;
export function select(o) {
  if (o.kind === 'launch' && hooks.showLaunch) { hooks.showLaunch(o); return; }   // its own card, with a live countdown
  if (o.kind === 'reentry' && hooks.showReentry) { hooks.showReentry(o.p); return; }   // a corridor's line: the prediction's card
  state.selected = o; orbitLines.removeAll(); let html = '';
  if (o.kind !== 'country') Country.clear(); else Country.highlight(o);
  if (o.kind === 'sat') {
    const i = Sats.info(o), l = L[o.layer];
    html = `<div class="k" style="--c:${l.color}">${esc(l.name)}</div><h2>${esc(o.name)}</h2><p class="note" style="margin:0 0 8px">${esc(explainSat(o, i))}</p>${o.id === '25544' || o.id === '48274' ? '<p class="note skel" id="crewLine" style="margin:0 0 8px;color:#7dffa6">Aboard now: …</p>' : ''}<dl>${row('NORAD', o.id)}${row('Altitude', fmt(i.alt) + ' km')}${row('Speed', fmt(i.speed) + ' km/h')}${row('Orbit period', i.period.toFixed(1) + ' min')}${row('Inclination', i.incl.toFixed(1) + '°')}${row('Over', i.lat.toFixed(2) + ', ' + i.lon.toFixed(2))}</dl>`;
    Sats.orbit(o);
  } else if (o.kind === 'air') {
    html = `<div class="k" style="--c:${o.mil ? '#ffb44d' : '#5fd3ff'}">${o.mil ? 'Military aircraft' : 'Aircraft'} · ${esc(o.src)}</div><h2>${esc(o.flight || o.hex)}</h2><dl>${row('ICAO hex', o.hex)}${o.type ? row('Type', o.type) : ''}${o.reg ? row('Registration', o.reg) : ''}${o.country ? row('Country', o.country) : ''}${row('Altitude', o.ground ? 'on ground' : fmt((o.alt || 0) / 0.3048) + ' ft')}${row('Speed', o.gs != null ? fmt(o.gs / 0.514444) + ' kt' : '—')}${row('Track', o.track != null ? Math.round(o.track) + '°' : '—')}${row('Squawk', o.squawk || '—')}${row('Last fix', Math.round((Date.now() - o.ts) / 1000) + ' s ago')}</dl>`;
  } else if (o.kind === 'volcano') {
    const wd = /^Q\d+$/.test(o.wiki) ? `<div class="acts"><a class="chipbtn" href="https://www.wikidata.org/wiki/${o.wiki}" target="_blank" rel="noopener">Wikidata</a></div>` : '';
    html = `<div class="k" style="--c:#ff5a36">Volcano</div><h2>${esc(o.name)}</h2><dl>${row('Type', o.type)}${o.elevationM ? row('Summit', fmt(o.elevationM) + ' m') : ''}${o.country ? row('Country', o.country) : ''}${row('Position', o.lat.toFixed(3) + '°, ' + o.lon.toFixed(3) + '°')}</dl>${wd}<div class="note" style="margin-top:8px">Wikidata says what this is, not whether it is erupting. Recent eruptions: Smithsonian Global Volcanism Program.</div>`;
  } else if (o.kind === 'company') {
    const wd = /^Q\d+$/.test(o.wiki) ? `<div class="acts"><a class="chipbtn" href="https://www.wikidata.org/wiki/${o.wiki}" target="_blank" rel="noopener">Wikidata</a></div>` : '';
    html = `<div class="k" style="--c:${o.color}">${esc(o.group)}</div><h2>${esc(o.name)}</h2><dl>${row('Employees', fmt(o.employees))}${o.industry ? row('Industry', o.industry) : ''}${o.country ? row('Headquarters', o.country) : ''}${o.founded ? row('Founded', o.founded) : ''}${o.exchange ? row('Listed on', o.exchange) : ''}</dl>${wd}<div class="note" style="margin-top:8px">Wikidata is edited by volunteers: figures can be out of date or wrong. Tower height follows employees, not value.</div>`;
  } else if (o.kind === 'country') {
    html = Country.html(o);
  } else if (o.kind === 'lighthouse') {
    const wd = /^Q\d+$/.test(o.wiki) ? `<div class="acts"><a class="chipbtn" href="https://www.wikidata.org/wiki/${o.wiki}" target="_blank" rel="noopener">Wikidata</a></div>` : '';
    const light = [o.colour, o.character].filter(Boolean).join(' · ');
    html = `<div class="k" style="--c:#ffe27a">${o.status ? 'Disused lighthouse' : 'Lighthouse'}</div><h2>${esc(o.name || 'Unnamed lighthouse')}</h2><dl>${o.heightM ? row('Height', fmt(o.heightM) + ' m') : ''}${light ? row('Light', light) : ''}${o.rangeNm ? row('Range', fmt(o.rangeNm) + ' nautical miles') : ''}${o.built ? row('Built', o.built) : ''}${o.operator ? row('Run by', o.operator) : ''}${row('Position', o.lat.toFixed(4) + '°, ' + o.lon.toFixed(4) + '°')}</dl>${wd}<div class="note" style="margin-top:8px">© OpenStreetMap contributors (ODbL)</div>`;
  } else if (typeof o.cardHtml === 'function') {   // a self-describing object: its module builds the card (escaping is its job)
    html = o.cardHtml();
  } else if (o.kind === 'quake') {
    const link = /^https:\/\//.test(o.url) ? `<div class="acts"><a class="chipbtn" href="${esc(o.url)}" target="_blank" rel="noopener">USGS page</a></div>` : '';
    html = `<div class="k" style="--c:#ff7b4f">Earthquake</div><h2>M${o.mag.toFixed(1)}</h2><dl>${row('Where', o.place)}${row('When', new Date(o.time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC')}${row('Depth', fmt(o.depth) + ' km')}</dl>${link}`;
  }
  const following = Follow.obj === o, card = $('#card');
  const followBtn = (o.kind === 'sat' && SatModels.classify(o)) || o.kind === 'air' ? `<button class="chipbtn" id="btnFollow">${following ? 'Stop following' : 'Follow in 3D'}</button>` : '';
  const seeBtn = o.kind === 'sat' ? '<button class="chipbtn" id="btnSee" style="color:#7dffa6" title="Its passes over you in the next 3 days, with reminders">When can I see it?</button>' : '';
  const shareBtn = o.kind === 'air' ? '<button class="chipbtn" id="btnShareAir" title="Copy a link that finds this plane">Share</button>' : '';
  const ll = o.kind === 'air' ? [o.cur?.lat ?? o.lat, o.cur?.lon ?? o.lon] : [o.lat, o.lon];   // hand off to the nearest live camera (cams.js)
  const camBtn = hooks.camHandoff && !['cam', 'country', 'sat', 'launch'].includes(o.kind) && Number.isFinite(ll[0]) && Number.isFinite(ll[1]) ? '<button class="chipbtn" id="btnNearCam" style="color:#ff6fb5" title="The nearest public traffic camera, its picture cast into 3D">📷 Nearest camera</button>' : '';
  card.innerHTML = `<button class="x" aria-label="Close">×</button>${html}${provBlock(o)}<div class="acts">${following ? '' : '<button class="chipbtn" id="btnFocus">Fly to</button>'}${followBtn}${seeBtn}${shareBtn}${camBtn}</div>`;
  card.classList.add('show');
  card.querySelector('.x').onclick = closeCard;
  if ($('#btnFocus')) $('#btnFocus').onclick = () => flyToObject(o);
  if ($('#btnShareAir')) $('#btnShareAir').onclick = () => hooks.shareCopy();
  if ($('#btnNearCam')) $('#btnNearCam').onclick = () => hooks.camHandoff(ll[0], ll[1]);
  if ($('#btnSee')) $('#btnSee').onclick = () => hooks.satPasses(o);
  if ($('#crewLine')) Crew.load().then(() => { const el = $('#crewLine'); if (!el || state.selected !== o) return; const n = Crew.aboard(o.id === '25544' ? 'ISS' : 'Tiangong').length;
    el.classList.remove('skel'); el.innerHTML = `Aboard now: ${n} ${n === 1 ? 'person' : 'people'} · <a href="#" id="crewWho">who?</a>`; $('#crewWho').onclick = e => { e.preventDefault(); Crew.open(); }; }, () => { const el = $('#crewLine'); if (el) el.remove(); });
  if (o.kind === 'country') Country.after(o);
  if (typeof o.afterCard === 'function') o.afterCard(card);
  if (o.kind === 'air') hooks.airCard?.(o, card);   // aircard.js: type, operator, route, photo, trail
  if ($('#btnFollow')) $('#btnFollow').onclick = () => following ? Follow.stop() : o.kind === 'air' ? AirModels.follow(o) : SatModels.follow(o);
}
hooks.reselect = select;
hooks.closeCard = () => closeCard();
/** Another module is taking the card: drop the selected object and its orbit line / country outline, keep the card. */
hooks.clearSelection = () => { state.selected = null; orbitLines.removeAll(); Country.clear(); };
export function closeCard() { hooks.clearSelection(); $('#card').classList.remove('show'); syncCard(); }
/* Close means stop. Modules that write #card themselves and start something with it (the near-miss HUD, a flyby's
   rings, a launch replay, a re-entry corridor) call hooks.onCardClosed(marker, stop) with the attribute their card
   carries: stop runs once that card is closed by any route (×, Esc, a click on empty globe, the phone's Layers button,
   a module's own close) or another card replaces it. Watching the card itself covers the routes that only remove .show.
   Focus: a card that held focus gives it back to what opened it (or the globe), as Earth now does. */
const owners = cardOwners(), cardEl = $('#card');
let cardOpen = cardEl.classList.contains('show'), opener = null;
hooks.onCardClosed = (marker, stop) => owners.own(marker, stop);
/** Focus and owners after the card changed. closeCard() runs it at once, so code that closes the card and then reads
    state in the same task (Look up saving the camera lock) sees the owners already stopped; the observer below is the
    backstop for modules that only remove .show or write the card themselves. */
function syncCard() {
  const shown = cardEl.classList.contains('show'), a = document.activeElement;
  if (shown && !cardOpen) opener = a && a !== document.body && !cardEl.contains(a) ? a : null;
  if (!shown && cardOpen) {
    const back = opener && opener.isConnected && opener.getClientRects().length ? opener : $('#globe');
    if (a && cardEl.contains(a)) back?.focus({ preventScroll: true });
    opener = null;
  }
  cardOpen = shown;
  document.body.classList.toggle('card-open', shown);   // the zoom pad steps aside (globe.html)
  owners.check(shown, m => !!cardEl.querySelector(`[${m}]`));
}
new MutationObserver(syncCard).observe(cardEl, { attributes: true, attributeFilter: ['class'], childList: true });
/** A phone's card covers the lower part of the view, or its right half held sideways: how far (radians) to aim below and to the right of a target, so that it stands in the middle of what is left. */
function cardShift() {
  const c = $('#card'), out = { down: 0, right: 0 }; if (!compact() || !c.classList.contains('show')) return out;
  const half = Math.tan(camera.frustum.fovy / 2);
  if (c.offsetWidth >= innerWidth * 0.75) out.down = Math.atan(Math.max(0, 1 - (66 + c.offsetTop) / innerHeight) * half);
  else out.right = Math.atan(Math.max(0, 1 - c.offsetLeft / innerWidth) * half * innerWidth / innerHeight);
  return out;
}
hooks.cardShift = cardShift;   // follow.js, country.js
/** Fly to `y` metres north and `z` up of a point (its local frame), looking north and `pitch` radians up, turned by the card's shift. */
function flyAim(at, y, z, pitch, { down, right }) {
  const T = C.Transforms.eastNorthUpToFixedFrame(at), a = pitch - down, V = (x, n, u) => new C.Cartesian3(x, n, u);
  const world = v => C.Matrix4.multiplyByPointAsVector(T, v, V(0, 0, 0));
  camera.flyTo({ destination: C.Matrix4.multiplyByPoint(T, V(0, y, z), V(0, 0, 0)),
    orientation: { direction: world(V(Math.sin(right), Math.cos(right) * Math.cos(a), Math.cos(right) * Math.sin(a))), up: world(V(0, -Math.sin(a), Math.cos(a))) }, duration: 2.5 });
}
export function flyToObject(o) {
  release();
  const shift = cardShift(), flyDeg = (lon, lat, h, pitch) => {
    if (!(shift.down || shift.right)) flyTo(lon, lat, h, pitch);
    else if (Number.isFinite(lon) && Number.isFinite(lat)) flyAim(C.Cartesian3.fromDegrees(lon, lat, h), 0, 0, C.Math.toRadians(pitch), shift);
  };
  if (o.kind === 'sat') { const st = SatModels.state(o), p = st.ok ? st.pos : o.pt.position, h = C.Cartesian3.magnitude(p) - 6371000; const far = Math.max(2.5e6, h * 0.6); flyAim(p, -far * Math.cos(0.6), far * Math.sin(0.6), -0.6, shift); }
  else if (o.kind === 'air') flyDeg(o.cur?.lon ?? o.lon, (o.cur?.lat ?? o.lat) - 0.35, 45000, -50);
  else if (o.kind === 'lighthouse') flyDeg(o.lon, o.lat - 0.025, 7000, -45);
  else if (o.kind === 'airport') flyDeg(o.lon, o.lat - 0.16, 2.4e4, -35);
  else if (o.kind === 'transit' || o.kind === 'cam' || o.kind === 'cctv' || o.kind === 'alpr' || o.kind === 'bike') flyDeg(o.lon, o.lat - 0.02, 4000, -45);
  else if (o.kind === 'ship') flyDeg(o.at.lon, o.at.lat - 0.03, 3500, -50);
  else if (o.kind === 'country') Country.fly(o);
  else if (o.kind === 'volcano') flyDeg(o.lon, o.lat - 0.2, 3.5e4, -40);
  else if (o.kind === 'company') flyDeg(o.lon, o.lat - 0.6, 4.0e5, -50);
  else flyDeg(o.lon, o.lat - 1.2, 3.5e5, -60);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (Follow.obj) Follow.stop(); else { if (!$('#card').classList.contains('show')) hooks.endCompare?.(); closeCard(); } } });

/* Model lighting. Cesium lights glTF models from the real sun, which leaves aircraft over a night-time map almost black.
   Below 20 km the globe itself is unlit, so swapping the scene light there is safe: a soft light from overhead and
   slightly behind the viewer. Higher up the scene light must stay the sun (the globe's day/night shading uses it);
   satellites in Earth's shadow get an ambient term instead (satellites.js). */
export const Lighting = {
  sun: scene.light, fill: new C.DirectionalLight({ direction: new C.Cartesian3(0, 0, -1), intensity: 2.2 }),
  _up: new C.Cartesian3(), _fwd: new C.Cartesian3(),   // every frame below 22 km: scratch, not four new vectors a frame
  update() {
    if (camHeight() < 2.2e4) {
      const up = C.Cartesian3.normalize(camera.positionWC, this._up);
      const dir = C.Cartesian3.subtract(C.Cartesian3.multiplyByScalar(camera.directionWC, 0.45, this._fwd), up, this._fwd);
      C.Cartesian3.normalize(dir, this.fill.direction);
      if (scene.light !== this.fill) scene.light = this.fill;
    } else if (scene.light !== this.sun) scene.light = this.sun;
  },
};
