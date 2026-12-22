// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// Boot: splash, initial layers and feeds, keyboard, and the window.OW console handle.
import { $, Log, Net, Relay, Sound, Store, esc, fmt, regionOf, sleep, toast } from './util.js';
import { map } from './mapview.js';
import { Dyn, Feeds, Layers, Points, Sel, UI, glyphs, requestDraw, runFeed } from './engine.js';
import { Detail, Hover, Tracks, applyLayoutMode, openSheet, showTab } from './detail.js';
import { Air, Photos, publicAir } from './aircraft.js';
import { Sats } from './satellites.js';
import { AisWs, World, auroraOverlay, countryIso, fetchKp, irTiles, radarTiles, scanArea } from './feeds.js';
import { Fun, Locate, PRESETS, Presets, legendHtml } from './presets.js';
import { Brief, Welcome } from './brief.js';
import { Music, Synth } from './audio.js';
import { Keys, Probe, buildSetup, runDiagnostics } from './setup.js';
import { Cities } from './cities.js';
import { Hazards } from './hazards.js';
import { Measure } from './measure.js';
import { Share } from './share.js';
import { num } from '../core/format.js';
import './util.js';
import './mapview.js';
import './engine.js';
import './detail.js';
import './aircraft.js';
import './satellites.js';
import './feeds.js';
import './osmlayers.js';
import './ocean.js';
import './reentry.js';
import './darksky.js';
import './weather.js';
import './aviation.js';
import './trails.js';
import './presets.js';
import './brief.js';
import './audio.js';
import './setup.js';

/* ============================================================ INIT */
Detail.el = $('#detail'); Log.el = $('#log'); Brief.el = $('#brief'); Hover.el = $('#hovertip');
$('#legend').innerHTML = legendHtml();
buildSetup(); UI.build(); Presets.build(); applyLayoutMode(); Sound.toggle(Sound.on);
$('#btnLocate').addEventListener('click', () => Locate.go());
$('#brief').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) Brief.act(b.dataset.act); });
// buttons in the detail panel's HTML say data-do="…" (never onclick=, so the page's CSP needs no 'unsafe-inline'); only these actions exist,
// and their arguments come back through num() / the hex and serial the renderers already passed through idArg()
const ACTIONS = {
  fly: d => flyTo(num(d.lat), num(d.lon), num(d.z)),
  'air-trail': d => Air.trail(d.id), 'air-follow': d => Air.follow(d.id),
  'sat-track': d => Sats.drawTrack(Sats.byId.get(num(d.id))), 'clear-track': () => Sats.clearTrack(),
  tab: d => showTab(d.tabTo),
};
document.addEventListener('click', e => { const b = e.target.closest?.('[data-do]'); if (!b || !Object.hasOwn(ACTIONS, b.dataset.do)) return; e.preventDefault(); ACTIONS[b.dataset.do](b.dataset); });
Feeds.paused = true; // hold the scheduler until we know whether the relay is there
$('#verTag').textContent = 'v' + OW_VERSION;
export const Splash = {
  lines: [], done: false,
  line(k, v, cls = '') { const el = $('#boot'); const cur = $('.cursor', el); if (cur) cur.classList.remove('cursor'); const d = document.createElement('div'); d.innerHTML = `<span>${esc(k)}</span><span class="${cls}">${esc(v)}</span>`; el.appendChild(d); while (el.children.length > 7) el.firstChild.remove(); },
  async run() {
    const t0 = Date.now(); const ok = await Relay.check(); Keys.relayStatus(); Feeds.paused = false;
    this.line('relay', ok ? (Relay.usingCustom() ? 'custom relay answering' : 'helper online · aircraft feeds unlocked') : (Relay.custom ? 'custom relay not answering' : Relay.local ? 'helper not answering' : location.hostname === 'destinjones.github.io' ? 'public relay · NOAA storms, cameras, cables' : 'not running · aircraft feeds locked'), ok ? 'ok' : 'warn');
    if (Relay.custom && !Relay.usingCustom()) Log.warn('The custom relay (Setup tab) is not answering' + (ok ? ' — using the local helper instead' : ''));
    if (ok) Log.info(Relay.usingCustom() ? 'Custom relay answering — blocked sources routed through it' : 'Helper detected — aircraft, OpenSky, NYC cameras, NHC, cables, FIRMS and Windy go through it');
    else if (location.hostname !== 'destinjones.github.io') Log.warn(Relay.local ? 'Served from localhost but the helper /proxy route is not answering — is this serve.py / serve.js?' : 'Opened as a plain file: aircraft, OpenSky, NYC cameras, NHC, the live cable map, FIRMS and Windy are blocked by the browser. Run the helper (Setup tab) to enable them.');
    const watch = [['sats', 'orbital data'], ['air_mil', 'military ads-b'], ['quakes', 'seismic'], ['storms', 'storm tracks'], ['nws', 'weather warnings']]; const seen = new Set();
    for (let i = 0; i < 40 && seen.size < watch.length; i++) { await sleep(150); for (const [id, name] of watch) { const f = Layers.byId[id] && Layers.byId[id].feed; if (seen.has(id) || !f) continue; if (!Layers.byId[id].on) { seen.add(id); this.line(name, 'standby', ''); continue; } if (f.status === 'ok') { seen.add(id); this.line(name, `online · ${fmt.n(f.count)}`, 'ok'); } else if (f.status === 'error') { seen.add(id); this.line(name, f.notCarried ? 'needs the download version' : f.err.slice(0, 60), f.notCarried ? 'warn' : 'bad'); } } }
    // the website: said once the aircraft feeds have answered. The website relay carries no aircraft (core/relay.js), and
    // runFeed (engine.js) may already have said so when the first air_* feed stopped as notCarried: then it isn't repeated
    if (!ok && location.hostname === 'destinjones.github.io') {
      const air = publicAir() ? 'Website: adsb.lol aircraft (military, emergencies and the tiles nearest the centre), '
        : Feeds.airNotCarried ? '' : 'No live aircraft on the website: they need the free download. ';
      if (!publicAir()) Feeds.airNotCarried = true;   // said once per visit, here or in runFeed
      Log.info(air + 'NOAA hurricanes, NYC cameras and the live cable map come through the public relay; OpenSky, adsb.fi, FIRMS and Windy need the download (its helper)');
    }
    this.line('ready', `${((Date.now() - t0) / 1000).toFixed(1)} s`, 'ok'); this.done = true;
  },
  close(withAudio) {
    const el = $('#splash'); el.classList.add('out'); el.inert = true; $('#app').inert = false; setTimeout(() => { el.hidden = true; }, 650);   // fading out: no longer the modal
    if (withAudio) { Music.auto = true; Store.set('music_auto', true); Music.start(); } else { Music.auto = false; Store.set('music_auto', false); }
    if (!Store.get('welcomed', false)) Welcome.show(); else $('#map').focus({ preventScroll: true });   // the focus leaves the splash (the welcome takes it)
    requestDraw();
  },
};
$('#enterAudio').addEventListener('click', () => Splash.close(true)); $('#enterSilent').addEventListener('click', () => Splash.close(false));
// the splash is modal: the app behind it is inert (Tab and screen readers stay on the splash) and the safe choice has the focus
if (!$('#splash').hidden && !$('#splash').classList.contains('out')) { $('#app').inert = true; $('#enterSilent').focus({ preventScroll: true }); }
if (Music.auto) $('#enterAudio').classList.add('vibe'); else { $('#enterAudio').classList.remove('vibe'); $('#enterSilent').classList.add('primary'); }
Splash.run();
$('#btnAudio').addEventListener('click', () => Music.togglePop());
// close the soundtrack popover on an outside click; a click on something that was inside it (the popover re-renders itself, detaching the clicked button) does not count
document.addEventListener('click', e => { const pop = $('#audioPop'); if (pop.hidden) return; const inside = e.composedPath().some(n => n === pop || n === $('#btnAudio')); if (!inside) pop.hidden = true; });
for (const d of Layers.defs) if (d.on && d.enable) d.enable();
Share.restore();   // a shared link: its view, layers and drawing (share.js)
if (Locate.pos && Date.now() - Locate.pos.t < 24 * 3600e3) setTimeout(() => Brief.render(), 1500);
document.addEventListener('keydown', e => {
  const t = e.target, pop = $('#audioPop');
  if (e.key === 'Escape' && !pop.hidden) { pop.hidden = true; $('#btnAudio').focus(); return; }   // the popover first, also from its volume slider
  if (t && t.matches && t.matches('input,textarea,select')) {
    if (e.key === 'Escape') t.blur(); else if (e.key === '/' && t.id === 'q' && t.value && t.selectionStart === 0 && t.selectionEnd === t.value.length) e.preventDefault();   // already on a finished search: "/" means a new one
    return;
  }
  if (e.key === 'Escape' && e.defaultPrevented) return;   // the ruler's card took it (measure.js)
  if (e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key.toLowerCase();
  // a modal is up: the splash (the app is inert), a layer's warning or the hints card take no shortcuts; the welcome card only its own (Escape, 1-5)
  if ($('#app').inert || document.querySelector('.guard-back, #ooHints:not(.out)')) return;
  if (!$('#welcome').hidden && e.key !== 'Escape' && !/^[1-5]$/.test(k)) return;
  if (e.key === 'Escape') { Detail.clear(); map.closePopup(); Welcome.hide(); Fun.issFollow = false; Fun.issPending = 0; Locate.picking = false; } else if (e.key === '/') { e.preventDefault(); $('#q').focus(); $('#q').select(); } else if (k === 'l') { $('#rail').classList.toggle('hidden'); setTimeout(() => map.invalidateSize(), 50); } else if (k === 'p') { $('#btnPause').click(); }
  else if (k === 'm') Fun.surprise(); else if (k === 'i') Fun.followIss(); else if (k === 's') Sound.toggle(); else if (k === 'a') Music.toggle(); else if (k === 'n') { const ks = Object.keys(Synth.SETS); Music.setSet(ks[(ks.indexOf(Music.set) + 1) % ks.length]); if (!Music.playing) Music.start(); toast('Audio: ' + Music.label()); } else if (/^[1-5]$/.test(k)) { Welcome.hide(); Presets.apply(PRESETS[+k - 1].id); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) { requestDraw(); Sats.prop(true); Brief.render(); } });
try { // the ADS-B and GDELT limits are per IP address, so a second open copy halves everyone's budget
  const bc = new BroadcastChannel('open-overwatch'); const me = Math.random().toString(36).slice(2); let warned = false;
  bc.onmessage = e => { if (e.data && e.data.id !== me) { if (e.data.t === 'hello') bc.postMessage({ t: 'here', id: me }); if (!warned) { warned = true; Log.warn('Another copy of this page is open in this browser. Aircraft and news sources rate-limit per IP address, so keep one copy running.'); } } };
  bc.postMessage({ t: 'hello', id: me });
} catch (e) { }
window.addEventListener('error', e => { if (/satellite|Leaflet|\bL\b/.test(e.message || '')) Log.error('Script: ' + e.message); });
Log.info('Open Overwatch v' + OW_VERSION + ' online · ' + Layers.defs.filter(d => d.on).length + ' layers active');
// console handle for tinkering: OW.Layers, OW.Dyn.air, OW.Feeds …
window.OW = { Cities, Hazards, Measure, Share, map, Layers, Feeds, Dyn, Sel, Detail, Log, Net, Relay, Store, Keys, Sats, Air, Probe, Points, World, Brief, Presets, Fun, Locate, Welcome, Hover, Sound, Music, Synth, Splash, Photos, glyphs, Tracks, scanArea, runFeed, runDiagnostics, countryIso, regionOf, showTab, openSheet, applyLayoutMode, fetchKp, AisWs, get auroraOverlay() { return auroraOverlay; }, get radarTiles() { return radarTiles; }, get irTiles() { return irTiles; } };
