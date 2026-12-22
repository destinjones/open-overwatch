// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// Selection, the details panel, tracks, hover tips, tabs and mobile sheets.
import { $, $$, C, debounce, esc, fmt, isHttp, late, Log, PHONE, Sound, throttle } from './util.js';
import { map } from './mapview.js';
import { Dyn, Movers, Sel, glyphs, requestDraw, tipOf } from './engine.js';
import { provBlock } from '../core/liveprov.js';

/* ============================================================ selection + detail panel */
export const Detail = {
  el: null,
  show(kind, obj, id) { if (!kind || obj == null) return;   // a glyph that is part of something else (the plate-reader dot cloud) has no card
    Sel.kind = kind; Sel.obj = obj; Sel.id = id ?? obj.id ?? obj.hex; late.Sats?.syncTrack(); this.render(); showTab('detail'); if (PHONE.matches) { openSheet('panel'); this.reveal(obj); } requestDraw(); },
  /** The click handler of an area on the map (a warning polygon, a military area). Glyphs have no Leaflet layer of their own, so
   *  the handler only notes the card on the click, which goes on to the map's handler below: a glyph under the pointer wins,
   *  the measure tool still gets its point, and the area's card opens only when nothing else takes the click. */
  area(open) { return e => { e.originalEvent.ooArea = open; }; },
  /** Phones: the sheet just opened covers the lower half of the map (one side, held sideways), so pan the selection into what is still visible
   *  (after any fly-to in progress, which a pan would cancel). */
  reveal(o) {
    if (!Number.isFinite(o.lat) || !Number.isFinite(o.lon)) return; const id = Sel.id;
    const go = () => {
      if (moving) { map.once('moveend', go); return; }
      if (Sel.id !== id) return; const p = map.latLngToContainerPoint([o.lat, o.lon]), size = map.getSize(), c = sheetCover(), side = sheetSide();
      if (c) { const vis = size.y - c; if (p.y < 24 || p.y > vis - 24) map.panBy([0, p.y - vis / 2], { duration: .4 }); }
      else if (side) { const from = Math.max(0, -side), to = size.x - Math.max(0, side); if (p.x < from + 24 || p.x > to - 24) map.panBy([p.x - (from + to) / 2, 0], { duration: .4 }); }
    };
    setTimeout(go, 80);
  },
  live() { // moving-object feeds replace their objects on each update: follow the selection to the newest copy (kept if it is gone)
    const id = Sel.id, o = Sel.obj; let n = null;
    if (Sel.kind === 'air') n = Dyn.air.get(id);
    else if (Sel.kind === 'sat') n = late.Sats.byId.get(id);
    else if (Sel.kind === 'balloon') n = Dyn.balloons.get(id);
    else if (Sel.kind === 'ship') { for (const s of Dyn.ships.values()) if (s.id === id && s.src === o.src) { n = s; break; } }
    else for (const sid of Movers.order) { const m = Movers.sets[sid]; if (m.kind === Sel.kind) { n = m.items.get(id) || null; break; } }   // transit: the same object while it lives
    if (n) Sel.obj = n; return Sel.obj;
  },
  clear() { Sel.kind = null; Sel.obj = null; Sel.id = null; this.html = null; this.el.innerHTML = '<div class="empty"><b>Nothing selected.</b><br>Tap an aircraft, satellite, ship, camera, quake or event on the map. Tap open ground for a probe: weather, place, sun and an OSM scan of the area.</div>'; requestDraw(); Tracks.clear(); },
  html: null, retry: 0,
  render() {
    if (!Sel.kind) return; const r = Detail.renderers[Sel.kind]; if (!r) return;
    if ($('#panel').classList.contains('hidden')) return;   // phones: the Intel sheet is down (openSheet('panel') renders it)
    // a rebuild mid-press detaches the pressed button and the tap is lost (the Brief guards the same): again once it is over
    if (this.el.matches(':active')) { clearTimeout(this.retry); this.retry = setTimeout(() => this.render(), 300); return; }
    const o = this.live(), html = `<a class="backlink" href="#" data-do="tab" data-tab-to="brief">← Brief</a>` + r(o) + provBlock(o);   // provBlock: '' for unstamped things
    if (html !== this.html || !this.el.querySelector('.backlink')) {
      // the rebuild destroys the focused control: find it again by its place among the card's controls (the Brief does the same)
      const F = 'a[href],button,select,input,[tabindex]', af = document.activeElement, at = af && af !== this.el && this.el.contains(af) ? [...this.el.querySelectorAll(F)].indexOf(af) : -1, tag = at >= 0 ? af.tagName : '';
      this.html = html; this.el.innerHTML = html;
      if (at >= 0) { const n = this.el.querySelectorAll(F)[at]; if (n && n.tagName === tag) n.focus({ preventScroll: true }); }
    }   // unchanged: keep the nodes (a photo, a press)
  },
  renderers: {},
  head(color, kicker, title, sub, flags = []) { if (!/^[#\w(),.%\s-]+$/.test(String(color))) color = C.ink_faint; // a plain CSS colour only: it goes into a style attribute
    return `<div class="kicker"><span class="sw" style="background:${color}"></span><span class="label">${esc(kicker)}</span></div><h2>${esc(title)}</h2>${sub ? `<div class="sub">${sub}</div>` : ''}${flags.length ? `<div class="flags">${flags.map(f => `<span class="flag ${f.cls || ''}">${esc(f.t)}</span>`).join('')}</div>` : ''}`; },
  kv(rows) { return `<dl class="kv">${rows.filter(r => r && r[1] != null && r[1] !== '' && r[1] !== '—').map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`; }, // values are plain text, escaped here
  links(items) { return `<ul class="links">${items.filter(i => isHttp(i.url)).map(i => `<li><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.text)}</a>${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</li>`).join('')}</ul>`; },
};
setInterval(() => { // live panels refresh every 2 s, but not while the user is selecting text in them (a re-render would drop it)
  const ts = getSelection(); if (ts && !ts.isCollapsed && Detail.el.contains(ts.anchorNode)) return;
  if (document.activeElement && document.activeElement.tagName === 'SELECT' && Detail.el.contains(document.activeElement)) return;   // a menu in use (the trail length)
  if (Sel.kind && ['air', 'sat', 'ship', 'balloon', 'transit', 'airport'].includes(Sel.kind) && $('#tab-detail').classList.contains('on') && !document.hidden) Detail.render();
}, 2000);
window.flyTo = (lat, lon, z) => { const zz = Math.max(map.getZoom(), z || 6); map.flyTo(sheetAware([lat, lon], zz), zz, { duration: 0.8 }); };
/* ---- phones: an open sheet covers part of the map (the lower part, or one side when held sideways), so "centre on it" means the middle of what is still visible */
let moving = false; map.on('movestart', () => { moving = true; }); map.on('moveend', () => { moving = false; });
/** Held sideways the sheets stand beside the map: pixels of its width covered on the right (the Intel sheet), or minus those on the left (Layers). */
export function sheetSide() {
  if (!PHONE.matches) return 0; const m = $('#map').getBoundingClientRect();
  for (const [q, sign] of [['#panel', 1], ['#rail', -1]]) { const s = $(q); if (s.classList.contains('hidden')) continue; const w = s.getBoundingClientRect().width; return w < m.width * .75 ? sign * w : 0; }
  return 0;
}
/** Pixels of the map's height that a phone sheet covers (0 on a desktop, with no sheet up, or with one beside the map). */
export function sheetCover() {
  if (!PHONE.matches || sheetSide()) return 0; const m = $('#map'); if (!m) return 0; const mb = m.getBoundingClientRect();
  for (const s of [$('#panel'), $('#rail')]) if (s && !s.classList.contains('hidden')) { const r = s.getBoundingClientRect(); return Math.max(0, Math.min(mb.height, mb.bottom - Math.max(r.top, mb.top))); }
  return 0;
}
/** The map centre that puts latlng in the middle of the visible part of the map (above or beside a phone sheet) at zoom z: for
 *  flyTo / panTo (Center, search, Follow, Follow ISS). */
export function sheetAware(latlng, z = map.getZoom()) { const ll = L.latLng(latlng), c = sheetCover(), s = sheetSide(); return c || s ? map.unproject(map.project(ll, z).add([s / 2, c / 2]), z) : ll; }
export const Tracks = { group: L.layerGroup().addTo(map), clear() { this.group.clearLayers(); } };

/* ---- hover tooltip + click hit testing on the canvas */
const NO_HOVER = matchMedia('(hover: none)');
export const Hover = {
  el: null, last: null, key: null, w: 0, h: 0, box: null,
  // the map's offset in #stage and the stage's size, read once and again only after a resize: reading them on every
  // move, right after writing the tip, forced a layout per mouse move
  geom() { if (!this.box) { const stage = $('#stage').getBoundingClientRect(), rect = $('#map').getBoundingClientRect(); this.box = { x: rect.left - stage.left, y: rect.top - stage.top, w: stage.width, h: stage.height }; } return this.box; },
  hide() { if (!this.last) return; this.el.style.display = 'none'; $('#map').classList.remove('hit'); this.last = null; this.key = null; },
  move(e) {
    if (NO_HOVER.matches) return;   // a tap sends one mousemove and never a mouseout: the label would stay up
    const h = glyphs.hitTest(e.containerPoint);
    if (!h) { this.hide(); return; }
    if (!this.last) $('#map').classList.add('hit');
    this.last = h;
    const kindName = { air: 'Aircraft', sat: 'Satellite', ship: 'Vessel', balloon: 'Balloon', cam: 'Camera', quake: 'Quake', event: 'Event', gdacs: 'Alert', news: 'News', storm: 'Storm', fire: 'Fire', landing: 'Landing station', osm: 'OSM', cluster: 'Ships', bike: 'Bike share', transit: 'Transit', hotspot: 'Fire', fireperim: 'Wildfire', shape: 'Drawing', airport: 'Airport', alpr: 'Plate reader', milarea: 'Military area', buoy: 'Buoy', dart: 'Tsunami buoy', tide: 'Tide gauge', airq: 'Air quality', reentry: 'Re-entry' }[h.kind] || h.kind;
    const html = `<span class="k">${esc(kindName)}</span>${esc(tipOf(h))}`;
    if (html !== this.key) { this.key = html; this.el.innerHTML = html; this.el.style.display = 'block'; this.w = this.el.offsetWidth; this.h = this.el.offsetHeight; }   // measured only when the text changes
    const g = this.geom(); let x = g.x + e.containerPoint.x + 14, y = g.y + e.containerPoint.y + 14;
    if (x + this.w > g.w - 8) x = g.x + e.containerPoint.x - this.w - 10; if (y + this.h > g.h - 8) y -= this.h + 24;
    this.el.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;   // a compositor move, no layout
  },
};
map.on('resize', () => { Hover.box = null; }); addEventListener('resize', () => { Hover.box = null; });
map.on('mousemove', throttle(e => { Hover.move(e); const h = $('#hudPos'); if (h) h.textContent = `${fmt.ll(e.latlng.lat, ((e.latlng.lng + 540) % 360) - 180)} · Z${map.getZoom().toFixed(1)}`; }, 40));
map.on('zoomend', () => { const h = $('#hudPos'); if (h) h.textContent = `${fmt.ll(map.getCenter().lat, ((map.getCenter().lng + 540) % 360) - 180)} · Z${map.getZoom().toFixed(1)}`; });
map.on('mouseout movestart zoomstart', () => { if (Hover.el) Hover.hide(); });   // moved away under the pointer: the label would name something that is no longer there
map.on('click', e => {
  if (late.Measure && late.Measure.armed) return;   // the measure tool takes the clicks
  const h = glyphs.hitTest(e.containerPoint);   // a tap on an aircraft, quake... opens its card, even while a place is wanted
  if (!h && late.Locate && late.Locate.pick(e.latlng.lat, e.latlng.lng)) return;   // no location fix: a tap on open ground says where the visitor is
  if (h) { if (h.kind === 'cluster') { map.flyTo([h.obj.lat, h.obj.lon], h.obj.z, { duration: .8 }); return; } Detail.show(h.kind, h.obj); return; }
  if (e.originalEvent?.ooArea) { e.originalEvent.ooArea(); return; }   // an area under the pointer (Detail.area, a drawn shape): before the cables and the probe
  if (typeof late.cableHit === 'function') { const c = late.cableHit(e.latlng); if (c) { Detail.show('cable', c.properties, c.properties.id); return; } }
  late.Probe.open(e.latlng);
});

/* ============================================================ tabs + sheets */
export function showTab(id) { $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === id)); $$('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + id)); if (id === 'log') { Log.unread = 0; $('#logCount').textContent = ''; Log.flush(); } if (id === 'brief' && window.OW) late.Brief.render(); } // Brief is a const (never a window property); window.OW = INIT done
$$('.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
export function openSheet(which) {
  const was = $('#panel').classList.contains('hidden');
  $('#rail').classList.toggle('hidden', which !== 'rail'); $('#panel').classList.toggle('hidden', which !== 'panel'); $$('#mobilebar button').forEach(b => b.classList.toggle('on', b.dataset.sheet === which)); setTimeout(() => map.invalidateSize(), 50);
  if (which === 'panel' && was) { if ($('#tab-detail').classList.contains('on')) Detail.render(); else if ($('#tab-brief').classList.contains('on') && window.OW) late.Brief.render(); }   // both skip their refreshes while it is down
}
$$('#mobilebar button').forEach(b => b.addEventListener('click', () => openSheet(b.dataset.sheet)));
let wideRail = false;   // the two-rail layout as it was left: was its Layers rail hidden with L?
/** Sets up the layout the PHONE query asks for. An on-screen keyboard that resizes the window can switch a landscape tablet to
 *  the phone layout in the middle of typing: the sheet with the field in use stays up, and the rails come back as they were. */
export function applyLayoutMode() {
  const rail = $('#rail'), panel = $('#panel'), f = document.activeElement, typing = f && f.matches('input:not([type=checkbox],[type=radio],[type=range]),textarea,select') ? f : null;
  if (PHONE.matches) { openSheet(!typing ? 'none' : panel.contains(typing) ? 'panel' : rail.contains(typing) ? 'rail' : 'none'); }
  else { rail.classList.toggle('hidden', wideRail); panel.classList.remove('hidden'); }
  if (typing) requestAnimationFrame(() => typing.scrollIntoView({ block: 'nearest' }));
  setTimeout(() => map.invalidateSize(), 50);
}
// only when the layout really switches between phone and desktop: rotating a phone, or an on-screen keyboard that resizes
// the window (in-app browsers), must not close the sheet in use, and a rail hidden with L stays hidden
const relayout = () => { if (PHONE.matches) wideRail = $('#rail').classList.contains('hidden'); applyLayoutMode(); };
try { PHONE.addEventListener('change', relayout); } catch (e) { PHONE.addListener(relayout); }
try { new ResizeObserver(debounce(() => { map.invalidateSize(); requestDraw(); }, 100)).observe($('#map')); } catch (e) { } // embedded panes can size the map after load
setInterval(() => { if (document.hidden) return; const el = $('#map'); const sz = map._size; if (!sz || el.clientWidth !== sz.x || el.clientHeight !== sz.y) { map.invalidateSize({ pan: false }); requestDraw(); } }, 1500); // belt and braces for webviews that skip resize events
$('#btnLogClear').addEventListener('click', () => Log.clear());
$('#btnSound').addEventListener('click', () => Sound.toggle());
