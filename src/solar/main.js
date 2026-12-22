// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// Solar System view: one three.js scene in AU, from the Moon to the Local Group, on a logarithmic depth buffer.
// The camera rides along with whatever it is focused on; every module adds bodies to the registry (world.js) and
// gets an update(jd) per simulation step and a frame(view) per rendered frame.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LY_AU } from '../core/units.js';
import { SimClock, jdFromMs } from '../core/time.js';
import { smoothLog, Sharpen, PHONE, CALM } from './util.js';
import { FLIGHT, ease, logLerp, slerpDir, createProgress } from '../core/motion.js';
import { bodies, byKey, defineLayer, applyLayers, layer, phoneLayout } from './world.js';
import { createSky } from './sky.js';
import { createPlanets } from './planets.js';
import { createMoons } from './moons.js';
import { createSmallBodies, CLASS_LAYERS } from './smallbodies.js';
import { createSpacecraft } from './spacecraft.js';
import { createComets } from './comets.js';
import { createEclipses } from './eclipses.js';
import { createFind } from './find.js';
import { createLists } from './lists.js';
import { createDeepSpace } from './deepspace.js';
import { createCosmicWeb } from './cosmic.js';
import { createLightDelay } from './lightdelay.js';
import { createExoplanets } from './exoplanets.js';
import { createNerd } from './nerd.js';
import { createStory } from './story.js';
import { createUI } from './ui.js';
import { createEmbed, EMBED } from './embed.js';
import { createQuality } from './quality.js';
import { SOFTWARE_HINT } from '../core/gpu.js';

const showError = m => { const el = document.querySelector('#err'); el.style.display = 'block'; el.textContent = 'Something went wrong: ' + m; };
addEventListener('error', e => showError(e.message));
addEventListener('unhandledrejection', e => showError(e.reason?.message || String(e.reason)));

// ---- renderer, camera, controls
const renderer = new THREE.WebGLRenderer({ canvas: document.querySelector('#c'), antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight); renderer.outputColorSpace = THREE.SRGBColorSpace;
// error checks read every shader's info log as it's created, which forces the compile to finish right then (a stall,
// worst in Firefox, where each such call is a round trip to the GPU process); ?debug turns them back on
renderer.debug.checkShaderErrors = new URLSearchParams(location.search).has('debug');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1e-9, 1e15);  // 150 m .. 16 billion light-years
camera.up.set(0, 0, 1);
const controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, zoomSpeed: 2.2, rotateSpeed: 0.6, enablePan: true, screenSpacePanning: true, minDistance: 1e-6, maxDistance: 2.5e14 });   // out to ~4 billion light-years
controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;   // a two-finger pinch zooms and twists; it must not slide the view (pan: right-drag or ctrl/shift-drag on a computer)
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

// planet formulae: 1800-2200 (good to 2050, plausible beyond)
const clock = new SimClock({ min: jdFromMs(Date.UTC(1800, 0, 1)), max: jdFromMs(Date.UTC(2200, 0, 1)) });
Sharpen.camera = camera;
const sunView = new THREE.Vector3();   // the Sun in view space: every lit shader reads this one uniform

// ---- layers (order = the panel's order)
[{ id: 'orbits', name: 'Planet orbits', c: '#7dffa6', on: true }, { id: 'labels', name: 'Labels', c: '#e6edf3', on: true },
  { id: 'moons', name: 'Moons', c: '#cfd3da', on: true, n: 0 }, { id: 'dwarfs', name: 'Dwarf planets', c: '#e8cfb0', on: true }, { id: 'asteroids', name: 'Asteroids', c: '#c8b89e', on: true, n: 0 },
  ...CLASS_LAYERS, { id: 'comets', name: 'Comets', c: '#bfe3ff', on: true }, { id: 'craft', name: 'Spacecraft', c: '#ffb44d', on: true, n: 0 },
  { id: 'eclipses', name: 'Eclipses & occultations', c: '#ff8a5c', on: true },
  { id: 'stars', name: 'Stars near the Sun (HYG)', c: '#fff3d6', on: true, n: 0 }, { id: 'radio', name: 'Our radio bubble', c: '#7dffa6', on: true },
  { id: 'exo', name: 'Planets of other stars (NASA)', c: '#6fe0ff', on: true },
  { id: 'lightdelay', name: 'Light delay (as seen from Earth)', c: '#7dffa6', on: true }, { id: 'galaxy', name: 'Milky Way & galaxies', c: '#b6c6ff', on: true },
].forEach(defineLayer);

// ---- the world
const sky = createSky(scene);
const planets = createPlanets({ scene, sunView, renderer });
const moons = createMoons({ scene, sunView, renderer });
const small = createSmallBodies({ scene, renderer, sunView, focus: () => nav.focus });
const craft = createSpacecraft({ scene });
const comets = createComets({ scene, focus: () => nav.focus });
const deep = createDeepSpace({ scene, camera, renderer });
const web = createCosmicWeb({ scene, renderer });
const exo = createExoplanets({ scene, camera, renderer });

let find = null;   // find.js (search, share links), made after the UI
// ---- navigation: focus a body and fly there (log-interpolated distance), then keep riding along with it. Every flight
// eases with core/motion.js (the same curve as the hand-over from the globe) and reuses these vectors: no allocation per frame
const _dir = new THREE.Vector3(), _ride = new THREE.Vector3(), _off = new THREE.Vector3(), _lastOff = new THREE.Vector3(), _lastQ = new THREE.Quaternion();
let cardAsk = 0;
const newFly = (d1, dur, dir = null) => {
  const f = nav.fly || { from: new THREE.Vector3(), dir0: new THREE.Vector3(), dir1: new THREE.Vector3() };
  f.from.copy(controls.target); f.d0 = Math.max(camera.position.distanceTo(controls.target), 1e-12); f.d1 = Math.max(d1, 1e-12);
  f.t0 = performance.now(); f.dur = (CALM.matches ? Math.min(dur, FLIGHT.calm) : dur) * 1000;   // reduced motion: a jump (still a fly, so whatever waits for its end works as before)
  f.turn = !!dir; if (dir) { f.dir0.copy(camera.position).sub(controls.target).normalize(); f.dir1.copy(dir).normalize(); }
  return f;
};
const nav = {
  focus: byKey.earth, fly: null, free: false,   // free: the camera stays put and orbits the point it looks at, instead of riding along with the focused body
  release() { if (this.free) return; this.free = true; this.fly = null; controls.minDistance = 1e-6; cardAsk++; ui.showCard(null); this.focus?.onFocus?.(false); find?.syncHash(); },
  focusOn(b, dist = null, dur = FLIGHT.focus, card = true, dir = null) {   // dir: turn the view to look from there (unit vector, target -> camera)
    if (!b) return;
    const wasFree = this.free; this.free = false;
    const sys = b.exo && exo.X.systems.find(s => s.host === b.host);
    const d1 = Math.max(b.minDist ?? 0, dist ?? b.viewDist ?? (b.exo ? (sys ? exo.viewDistance(sys) : 0.25) : Math.max(b.radius * 4, b.kind === 'planet' ? b.radius * 3.2 : b.parent ? b.radius * 5 : 0.002)));   // never inside minDist (an old link to a star)
    if (b.exo) exo.load().catch(() => {});
    this.fly = newFly(d1, dur, dir);
    if (this.focus !== b) { this.focus?.onFocus?.(false); b.onFocus?.(true); }
    else if (wasFree) b.onFocus?.(true);   // let go of and picked again: release() told it it was no longer the focus
    this.focus = b; controls.minDistance = Math.max(b.minDist ?? b.radius * 1.15, 1e-7);   // minDist: an eclipse rides the Earth or Moon and stops above its surface
    // the card (its sky position, timeline, figures) is built in the next frame, not in the one the flight starts in
    if (!card) { cardAsk++; ui.showCard(null); }
    else { const n = ++cardAsk; requestAnimationFrame(() => { if (n === cardAsk && this.focus === b && !this.free) ui.showCard(b); }); }
    find?.syncHash();
  },
  flyDist(d, dur = 2) { this.fly = newFly(d, dur); },
  frame() {
    // the focus was removed (a picked asteroid or comet replaced by another, a planetary system unbuilt): let go, not ride a dead point
    if (!this.free && byKey[this.focus.key] !== this.focus) this.release();
    const p = this.focus.pos, f = this.fly;
    if (this.free && !f) return;
    if (f) {
      const s = Math.min(1, (performance.now() - f.t0) / f.dur), e = ease(s);
      if (f.turn) slerpDir(f.dir0, f.dir1, e, _dir); else _dir.copy(camera.position).sub(controls.target).normalize();
      controls.target.copy(f.from).lerp(p, e);
      camera.position.copy(controls.target).addScaledVector(_dir, logLerp(f.d0, f.d1, e));
      if (s >= 1) this.fly = null;
    } else if (!this.free) { camera.position.add(_ride.copy(p).sub(controls.target)); controls.target.copy(p); }
  },
};
renderer.domElement.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && (e.button === 2 || e.ctrlKey || e.shiftKey || e.metaKey)) nav.release(); }, true);   // panning leaves the body behind
addEventListener('keydown', e => { if (e.key === 'Escape' && !/input|textarea/i.test(e.target.tagName)) nav.release(); });
const lightDelay = createLightDelay({ scene, nav });
const eclipses = createEclipses({ scene, camera, nav, clock, story: { stopTour: () => story.stopTour() } });
const story = createStory({ scene, clock, nav, caption: (...a) => ui.caption(...a), onTourChange: on => ui.tourLabel(on) });
const quality = createQuality({ renderer, small, onAutoChange: q => { ui.renderLayers(); ui.caption(`Graphics set to ${q.name}`, 'Lowered automatically for smoother motion. You can change it in the layer panel.', '', 5000); } });
const ui = createUI({ camera, controls, clock, nav, story, small, deep, quality, exo });
// what a shared link to a star or a galaxy cluster needs loaded first (the planetary systems: exo.load, in find.js)
const linkLoads = { star: () => deep.needStars(), web: () => web.load().finally(() => applyLayers()) };
find = createFind({ nav, story, small, comets, exo, clock, camera, controls, caption: (...a) => ui.caption(...a), linkLoads });
ui.onShare = () => find.copyLink();
let retryLoad = () => Promise.resolve();   // set once the loads have started (below)
createLists({ craft, comets, small, clock, find, eclipses, retry: id => retryLoad(id) });
exo.onChange = () => { applyLayers(); ui.renderLayers(); };
const nerd = createNerd({ renderer, quality, small, exo, moons });
document.querySelector('#bNerd').onclick = () => { nerd.toggle(); if (nerd.open && phoneLayout()) document.querySelector('#dock').classList.remove('open'); };   // phones: the menu lies over it
ui.watchPanel(document.querySelector('#nerd'));
clock.onLimit = () => ui.caption('The clock stops here', 'The positions of the planets are worked out for the years 1800 to 2200 only.', '', 9000, true);
small.onChange = () => ui.renderLayers();
small.onNamed = b => find.flyTo(b);
if (quality.software) setTimeout(() => ui.caption('Slow graphics', SOFTWARE_HINT, '', 15000), 10e3);

// ---- the loop
let lastT = performance.now();
const view = { camera, camSun: 1, camFocus: 1, fade: (a, b, x, unit) => unit === 'ly' ? smoothLog(a * LY_AU, b * LY_AU, x) : smoothLog(a, b, x) };
function update(jd) {
  planets.update(jd); small.update(jd);
  for (const b of bodies) if (b.update && b.key !== 'moon' && !b.event) b.update(jd);
  byKey.moon.update(jd);                                      // after Earth
  for (const b of bodies) if (b.event) b.update(jd);          // eclipses and occultations sit on the Earth or the Moon: after both, or they trail by a step
  moons.update(jd);                                           // after their planets (Pluto included)
}
// the render loop can pause: inside the globe page this view sleeps while the globe is showing
const loop = {
  running: false,
  resume() { if (this.running) return; this.running = true; lastT = performance.now(); requestAnimationFrame(frame); },
  pause() { this.running = false; },
};
const embed = createEmbed({ camera, controls, nav, clock, loop, update });
if (EMBED) { small.defer(true); const enter = embed.api.enterFromGlobe; embed.api.enterFromGlobe = s => { small.defer(false); return enter(s); }; }
function frame(t) {
  if (!loop.running) return;
  const dt = Math.min((t - lastT) / 1000, 0.1); lastT = t; quality.tick(t); nerd.tick(t); tickBar(t);
  update(clock.tick(Math.max(dt, 0)));
  if (!embed.frame(view)) nav.frame();
  controls.update(); camera.updateMatrixWorld();
  view.camSun = camera.position.length(); view.camFocus = camera.position.distanceTo(controls.target); view.jd = clock.jd;
  sunView.set(0, 0, 0).applyMatrix4(camera.matrixWorldInverse);
  _off.copy(camera.position).sub(controls.target);   // the view moving relative to what it looks at (a zoom, an orbit, a flight) holds sharper maps back
  if (nav.fly || embed.api.active && !controls.enabled || _off.distanceToSquared(_lastOff) > 1e-6 * _off.lengthSq() || camera.quaternion.angleTo(_lastQ) > 1e-4) Sharpen.movedAt = t;
  _lastOff.copy(_off); _lastQ.copy(camera.quaternion);
  Sharpen.tick();
  sky.frame(view); planets.frame(view); moons.frame(view); small.frame(view); craft.frame(view); comets.frame(view); eclipses.frame(view); deep.frame(view); web.frame(view); exo.frame(view); lightDelay.frame(view);
  story.updatePulse(); ui.frame(view);
  renderer.render(scene, camera);
  embed.api.ready = true;
  requestAnimationFrame(frame);
}

// ---- start: near Earth (or ?focus=<key>), then fly in
update(clock.jd);
const startKey = new URLSearchParams(location.search).get('focus') || 'earth', first = byKey[startKey] || byKey.earth;
camera.position.copy(first.pos).add(new THREE.Vector3(0.6, -1, 0.35).normalize().multiplyScalar(first.key === 'earth' ? 0.004 : 3));
controls.target.copy(first.pos); nav.focus = first;
if (EMBED) {   // inside the globe: no splash, no opening flight; render one frame (to be ready) and wait for the hand-over
  document.querySelector('#load').classList.add('gone'); document.body.classList.add('embedded'); ui.start();
  loop.resume(); requestAnimationFrame(() => requestAnimationFrame(() => { if (!embed.api.active) loop.pause(); }));
  for (const a of document.querySelectorAll('a[href="globe.html"]')) a.addEventListener('click', e => { e.preventDefault(); embed.api.goToEarth(); });
} else {
  loop.resume();
  setTimeout(() => {
    document.querySelector('#load').classList.add('gone'); ui.start();
    nav.focusOn(first, first.key === 'earth' ? 0.0012 : 3, FLIGHT.far, !PHONE);   // phones: no card over the view at start
    ui.caption('The Solar System, right now', 'Every planet, moon, asteroid and spacecraft is where it really is at this moment. Scroll out, or pick a step below.', 'Tip: try the guided tour in the left panel.', 9000);
  }, 700);
}
// a load that fails marks its layer (the panel says "not loaded", the lists say "did not load" with a Try again)
const settle = (p, id) => p.then(() => { layer(id).failed = false; }, e => { console.warn(e); layer(id).failed = true; }).finally(() => { applyLayers(); ui.renderLayers(); });
const smallLoad = small.load().then(() => comets.init(small.S.comets, clock.jd, byKey.earth.pos));
const loads = [moons.load(), smallLoad, craft.load(), eclipses.load()];   // eclipses: 200 KB of Sun and Moon, so links to an event resolve   // stars, galaxies and most textures load as you approach them
const LOAD_LAYERS = ['moons', 'asteroids', 'craft', 'eclipses'];
find.boot = Promise.allSettled(loads);   // a link waits for these (a link pasted into an open page too)
/** Load again after a failure (the lists' "Try again"): the eclipses, or the spacecraft before any of them arrived (redone safely). */
retryLoad = id => (id === 'eclipses' ? settle(eclipses.load(), 'eclipses') : id === 'craft' && !craft.craft.length ? settle(craft.load(), 'craft') : Promise.resolve());
deep.onStars = () => { applyLayers(); ui.renderLayers(); };
if (!PHONE) setTimeout(() => { deep.needStars(); web.load().catch(e => console.warn(e)).finally(() => applyLayers()); }, 6000);   // desktops: in the background
document.querySelector('#q').addEventListener('focus', () => { deep.needStars(); if (!EMBED) small.defer(false); find.prepare(); }, { once: true });
// the search indexes (~35,000 names) built in an idle slice once the data is in, not on the first keystroke
Promise.allSettled([smallLoad, exo.X.loading].filter(Boolean)).then(() => (window.requestIdleCallback || setTimeout)(() => find.prepare()));   // searching for a star, or a named asteroid in the big file
loads.forEach((p, i) => settle(p, LOAD_LAYERS[i]));
// ---- the loading bar (solar.html #prog): the boot loads, then the 19 MB asteroid file whenever it is fetched. The files
// don't report bytes, so the bar creeps while they are in flight and fills as each lands (core/motion.js createProgress):
// it never jumps or goes back, and it moves on the compositor only (a transform)
const bar = { el: document.querySelector('#prog'), meter: null, shown: -1, big: false, doneBig: null };
const track = (weights, promises) => {
  const m = createProgress(weights), now = performance.now();
  for (const [id, p] of Object.entries(promises)) { m.start(id, now); p.finally(() => m.finish(id, performance.now())).catch(() => {}); }
  bar.meter = m; bar.shown = -1; bar.el?.classList.remove('done');
};
track({ moons: 0.1, asteroids: 5.8, craft: 1.9, eclipses: 0.2 }, Object.fromEntries(LOAD_LAYERS.map((id, i) => [id, loads[i]])));   // roughly MB
function tickBar(t) {
  if (!bar.el) return;
  if (small.S.loadingAll && !bar.big) { bar.big = true; let done; track({ b: 19 }, { b: new Promise(r => { done = r; }) }); bar.doneBig = done; }
  if (bar.big && !small.S.loadingAll) { bar.big = false; bar.doneBig?.(); }
  const m = bar.meter; if (!m) return;
  const v = m.value(t);
  if (Math.abs(v - bar.shown) > 0.002 || (v >= 1 && bar.shown < 1)) { bar.shown = v; bar.el.firstElementChild.style.transform = `scaleX(${v.toFixed(3)})`; }
  if (v >= 1 && m.complete) { bar.meter = null; bar.el.classList.add('done'); }
}
// a shared link (solar.html#f=craft:Juno&t=...): applied once the bodies it may name exist
const linked = !EMBED && !!location.hash && location.hash.length > 3;
if (!linked) find.ready = true;
if (linked) find.boot.then(() => setTimeout(async () => { const named = await find.applyHash(location.hash); find.ready = true; if (named) ui.caption('Shared view', 'Opened from a link' + (clock.live ? ', live.' : ', at ' + new Date((clock.jd - 2440587.5) * 864e5).toISOString().slice(0, 16).replace('T', ' ') + ' UTC.'), 'Press NOW to come back to the present.', 7000, true); }, 900));
setInterval(() => { if (!EMBED && !nav.fly) find.syncHash(); }, 2000);   // time and distance change as you go

/* GPU warm-up while idle. three.js uploads a texture and compiles a shader the first time something is drawn, so the
   hand-over from the globe froze for ~0.6 s on the planet maps, and every new object type hitched once. Here textures
   go up one per idle slice as they arrive (the view may be paused inside the globe), and once the data is in, the
   scene's shaders are compiled with compileAsync (parallel compile where the browser has it). */
{
  const done = new WeakSet(), idle = fn => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 200));
  const pending = () => {
    const out = [];
    scene.traverse(o => { const m = o.material; if (!m) return;
      for (const t of [m.map, ...Object.values(m.uniforms || {}).map(u => u.value)]) if (t && t.isTexture && t.image && !done.has(t)) out.push(t); });
    return out;
  };
  // "idle" between two frames of a pinch is not idle, nor the second after a click in the globe's panels (a layer
  // switched on is seconds of work there): an upload waits until nobody has touched this page, or the globe around it,
  // for 2.5 s, and until the browser offers an idle slice long enough for it (deadline.timeRemaining(), ~6 ms per million
  // pixels once decoded off-thread). A slice forced by a timeout is never used: that is how uploads landed mid-interaction.
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'click', 'input', 'change']) addEventListener(ev, () => { window.OO_inputAt = Date.now(); }, { passive: true, capture: true });
  const touched = () => { let t = window.OO_inputAt || 0; try { if (EMBED && parent.OO_inputAt) t = Math.max(t, parent.OO_inputAt); } catch (e) { /* not same-origin */ } return Date.now() - t < 2500; };
  const idleSlice = fn => (window.requestIdleCallback ? requestIdleCallback(fn) : setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 50 }), 200));
  const costMs = t => Math.min(45, 2 + (t.image.width || 0) * (t.image.height || 0) / 1e6 * 6);
  const step = deadline => {
    if (touched() || deadline.didTimeout || document.hidden) { setTimeout(() => idleSlice(step), 700); return; }
    const t = pending()[0];
    if (!t) { setTimeout(() => idleSlice(step), 1500); return; }
    if (deadline.timeRemaining() < costMs(t)) { setTimeout(() => idleSlice(step), 300); return; }   // not enough room in this slice: a later, emptier one
    renderer.initTexture(t); done.add(t); idleSlice(step);
  };
  idleSlice(step);
  const warm = () => new Promise(res => idle(() => renderer.compileAsync(scene, camera).catch(e => console.warn('shader warm-up', e)).finally(res)));
  embed.api.warm = false;   // the globe waits for this before handing over
  warm().then(() => { embed.api.warm = true; }); Promise.allSettled(loads).then(warm);   // what exists now, then the rest once the data is in
  setTimeout(() => { embed.api.warm = true; }, 8000);   // never hold the hand-over longer than this
}
applyLayers();

window.OOSS = { THREE, scene, camera, controls, clock, bodies, byKey, small, moons, comets, craft, eclipses, find, quality, web, exo, nav, story, renderer, LY: LY_AU, embed: embed.api, loop };
