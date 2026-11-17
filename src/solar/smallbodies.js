// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// Every catalogued asteroid (1.57M, JPL SBDB) and closed-orbit comet, each solving Kepler's equation in the vertex
// shader, plus the named worlds (dwarf planets, famous asteroids) as focusable bodies. Named comets: comets.js.
import * as THREE from 'three';
import { KM_AU, DEG } from '../core/units.js';
import { positionAt, orbitPath, periodDays } from '../core/kepler.js';
import { CLASSES, viewSmallBodies, decodeElements, cometElements, packSmallBodies, DEFAULT_EPOCH } from '../core/smallbodies.js';
import { fetchAsset } from '../core/assets.js';
import { readAsteroidRecord } from './asteroidrecord.js';
import { distance, period } from '../core/format.js';
import { decodeSolarView } from '../core/solarlink.js';
import { TRACKS, trackOrbit } from '../core/whereis.js';
import { trackPosition } from '../core/craft.js';
import { formatUtc } from '../core/time.js';
import { LOGDEPTH_V, LOGDEPTH_F, PHONE, rebasedLine, refill, rebase, flatTexture } from './util.js';
import { globeMaterial } from './planets.js';
import { chunkRanges } from '../core/motion.js';
import { addBody, removeBody, byKey, bodies, layer, layerOn, onLayers } from './world.js';

const CLASS_STYLE = [ // colour, per-point brightness (the main belt is 1.47M points: keep each faint), default on
  [[0.78, 0.72, 0.62], 0.032], [[1.0, 0.42, 0.32], 0.38], [[0.5, 0.9, 0.55], 0.24], [[0.82, 0.6, 1.0], 0.6],
  [[0.45, 0.72, 1.0], 0.4], [[1.0, 0.76, 0.42], 0.14], [[0.7, 0.7, 0.7], 0.3],
];
export const CLASS_LAYERS = CLASSES.map((name, i) => ({ id: 'cls' + i, name, c: '#' + new THREE.Color(...CLASS_STYLE[i][0]).getHexString(), on: true, sub: true }));

const DWARFS = [ // SBDB label, display name, radius km, colour, fact
  ['1 Ceres', 'Ceres', 469.7, '#c9c2b8', 'The largest object in the asteroid belt; NASA\'s Dawn orbited it 2015–2018.'],
  ['134340 Pluto', 'Pluto', 1188.3, '#e8cfb0', 'Visited by New Horizons in July 2015: a heart-shaped nitrogen glacier and mountains of water ice.'],
  ['136199 Eris', 'Eris', 1163, '#e6e6ea', 'Almost exactly Pluto\'s size; its discovery in 2005 is why Pluto was reclassified.'],
  ['136108 Haumea', 'Haumea', 780, '#e0e0e0', 'Spins every 4 hours, stretched into an egg shape, and has a ring.'],
  ['136472 Makemake', 'Makemake', 715, '#e3b38f', 'A reddish dwarf planet in the Kuiper belt.'],
  ['90377 Sedna', 'Sedna', 500, '#d06a4f', 'Its 11,400-year orbit reaches about 940 AU from the Sun.'],
  ['486958 Arrokoth', 'Arrokoth', 18, '#c46d57', 'The most distant object ever visited (New Horizons, 2019): two lobes gently stuck together.'],
  ['4 Vesta', 'Vesta', 262.7, '#bdb6aa', 'Second-largest asteroid; Dawn orbited it in 2011–2012.'],
  ['101955 Bennu', 'Bennu', 0.245, '#8f8a84', 'OSIRIS-REx collected 121 g of it and brought it to Earth in 2023.'],
  ['433 Eros', 'Eros', 8.4, '#b09a80', 'The first asteroid a spacecraft landed on (NEAR Shoemaker, 2001).'],
];

const VERT = LOGDEPTH_V + `
  attribute float a; attribute float e; attribute float inc; attribute float node; attribute float peri; attribute float m0; attribute float cls;
  uniform float uDays; uniform float uShow[7]; uniform vec3 uCol[7]; uniform float uSize; uniform float uPR; varying vec3 vC;
  void main() {
    int c = int(cls + 0.5);
    if (uShow[c] < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
    // the same decoding and Newton iteration as src/core (kepler.js, smallbodies.js)
    float M = mod(m0 * 6.2831853 + 0.0172020990 * pow(a, -1.5) * uDays, 6.2831853);
    float E = e < 0.8 ? M + e * sin(M) : 3.1415927;
    for (int k = 0; k < 9; k++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
    float xv = a * (cos(E) - e), yv = a * sqrt(max(1.0 - e * e, 0.0)) * sin(E);
    float O = node * 6.2831853, w = peri * 6.2831853, i = inc * 3.1415927, cO = cos(O), sO = sin(O), cw = cos(w), sw = sin(w), ci = cos(i), si = sin(i);
    vec3 p = vec3((cO * cw - sO * sw * ci) * xv + (-cO * sw - sO * cw * ci) * yv, (sO * cw + cO * sw * ci) * xv + (-sO * sw + cO * cw * ci) * yv, sw * si * xv + cw * si * yv);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); gl_PointSize = uSize * uPR * (c == 1 ? 1.4 : 1.0); vC = uCol[c];
    #include <logdepthbuf_vertex>
  }`;
const FRAG = LOGDEPTH_F + `uniform float uFade; varying vec3 vC;
  void main() {
    #include <logdepthbuf_fragment>
    float a = smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(vC * a * uFade, 1.0);
    #include <colorspace_fragment>
  }`;

const UPLOAD_CHUNK = 131072;   // points per GPU upload (2 MB): one chunk a frame
const LEAVE_EARTH = 1.5;   // AU from the Sun: the camera is on its way out, so the big asteroid file is worth fetching

export function createSmallBodies({ scene, renderer, sunView, focus: focusOf = () => null }) {
  // defer 'near': hold the big file back until the camera first leaves Earth's neighbourhood (frame) or the search box
  // is used (main.js); inside the globe main.js sets defer(true) until the view is entered
  const S = { epoch: DEFAULT_EPOCH, made: '', named: [], comets: [], files: [], fileList: [], records: new Map(), points: [], cometPoints: null, loadingAll: false, full: !PHONE, defer: 'near' };
  // a shared link to (or a search for) a named asteroid kept in the big file needs that file before the link is applied
  const linked = decodeSolarView(location.hash), q = linked?.query?.toLowerCase();
  // (a #q= search only when it names one outright, "433 Eros" or "Eros": its top hit may well be a planet otherwise)
  const isQuery = n => n[2].toLowerCase() === q || n[2].replace(/^\d+ /, '').toLowerCase() === q;
  const linkNeedsBig = () => !!linked && S.named.some(n => n[0] === 'b' && (linked.focus ? linked.focus === 'ast:' + n[2] : !!q && isQuery(n)));
  const uniforms = {
    uDays: { value: 0 }, uFade: { value: 1 }, uShow: { value: CLASS_STYLE.map(() => 1) }, uSize: { value: PHONE ? 1.6 : 1.5 }, uPR: { value: renderer.getPixelRatio() },
    uCol: { value: CLASS_STYLE.map(([c, k]) => new THREE.Vector3(...c).multiplyScalar(k)) },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });

  // A file's points go to the GPU in chunks, one chunk per rendered frame (frame() below): the 1.27M of the big file
  // were 34 MB in a single frame, the longest freeze of a flight out from Earth. Each chunk is views into the one buffer
  // (nothing copied); its stand-in position is 1 byte a point, not 12 (the shader never reads it: it only sizes the draw
  // call), and its bounding sphere is fixed, or three.js walks every point to compute one on the first draw.
  const uploads = [];
  function pointsFor(buffer, mat = material) {
    const v = viewSmallBodies(buffer), group = new THREE.Group(), u16 = arr => new THREE.BufferAttribute(arr, 1, true);
    const chunk = ([i0, i1]) => () => {
      const g = new THREE.BufferGeometry(), sub = arr => arr.subarray(i0, i1);
      g.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(i1 - i0), 1));
      g.setAttribute('a', new THREE.BufferAttribute(sub(v.a), 1));
      g.setAttribute('e', u16(sub(v.e))); g.setAttribute('inc', u16(sub(v.i))); g.setAttribute('node', u16(sub(v.node))); g.setAttribute('peri', u16(sub(v.peri))); g.setAttribute('m0', u16(sub(v.M0)));
      g.setAttribute('cls', new THREE.BufferAttribute(sub(v.cls), 1));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
      const p = new THREE.Points(g, mat); p.frustumCulled = false; group.add(p);
    };
    const parts = chunkRanges(v.N, UPLOAD_CHUNK).map(chunk);
    parts.shift()?.();   // the first now: the layer is never empty once its file is in
    for (const f of parts) uploads.push({ group, f });
    scene.add(group);
    return { points: group, view: v };
  }
  // (a big-file asteroid read on its own, on a level that doesn't load that file: S.records, whenElements below)
  const elementsOf = (file, idx) => { const f = S.files[file === 'b' ? 1 : 0]; return f ? decodeElements(f.view, idx, S.epoch) : file === 'b' ? S.records.get(idx) || null : null; };
  const count = () => (S.files[0] ? S.files[0].view.N : 0) + (S.full && S.files[1] ? S.files[1].view.N : 0);

  async function load() {
    const meta = await fetchAsset('data/solar/small_bodies.json', 'json');
    S.epoch = meta.epoch_jd; S.named = meta.named; S.comets = meta.comets; S.made = meta.made; S.fileList = meta.files || [];   // made: when the SBDB copy was taken (the comet list says it)
    const needAll = S.defer !== true && linkNeedsBig(); if (needAll) S.defer = false;   // (true: inside the globe)
    try { S.files[0] = pointsFor(await fetchAsset('data/solar/asteroids_a.bin')); landA(true); } catch (e) { landA(false); throw e; }
    layer('asteroids').n = count();
    addNamedWorlds(); addComets();
    if (S.full) { const all = loadAll(); if (needAll) await all; }   // the link is applied once load() is done
  }
  let allLoad = null;
  function loadAll() { // the other 1.27M (19 MB): only on the higher quality levels (quality.js), and not while
    // the camera sits at Earth or is preloaded inside the globe (S.defer), where most visitors never come out this far
    if (S.defer || S.files[1]) return Promise.resolve();
    return allLoad || (allLoad = (async () => {
      S.loadingAll = true;
      try { S.files[1] = pointsFor(await fetchAsset('data/solar/asteroids_b.bin')); S.files[1].points.visible = layerOn('asteroids') && S.full; layer('asteroids').n = count(); onChange(); }
      catch (e) { console.warn('asteroids_b', e); } finally { S.loadingAll = false; allLoad = null; }
    })());
  }
  let onChange = () => {}, onNamed = () => {}, onNamedFailed = () => {};
  let landA; const aLanded = new Promise(r => { landA = r; });   // true once the bright file is in, false if it failed
  const reading = new Map();
  /** Promise of true once this named asteroid's elements are at hand (false if they could not be had): the bright file
   *  on its way; the big file where this quality level loads it; otherwise just its own record (the points stay off, and
   *  a phone is not sent 19 MB for one asteroid). */
  function whenElements(n) {
    const [file, idx] = n;
    if (elementsOf(file, idx)) return Promise.resolve(true);
    if (file !== 'b') return aLanded;
    const whole = () => { S.defer = false; return loadAll().then(() => !!S.files[1]); };
    if (S.full) return whole();
    if (!reading.has(idx)) {
      const N = S.fileList[1]?.count;
      const p = !N ? whole() : readAsteroidRecord('asteroids_b.bin', N, idx, S.epoch).then(el => { S.records.set(idx, el); return true; },
        e => { if (e.noRange) return whole(); console.warn('asteroid record', n[2], e); return false; });
      reading.set(idx, p); p.finally(() => reading.delete(idx));
    }
    return reading.get(idx);
  }
  /** The body for a named asteroid, once its elements are here; null if they could not be had (a shared link waits on this). */
  const namedBody = n => whenElements(n).then(ok => (ok && elementsOf(n[0], n[1]) ? asteroidBody(n) : null));

  function addNamedWorlds() {
    for (const [label, name, rkm, color, fact] of DWARFS) {
      const hit = S.named.find(n => n[2] === label); if (!hit) continue;
      const el = elementsOf(hit[0], hit[1]); if (!el) continue;
      const R = rkm * KM_AU, group = new THREE.Group(); scene.add(group);
      // lit by the Sun like every other globe here (the scene has no three.js lights: a Lambert material drew these black)
      const mat = globeMaterial(sunView, {}); mat.uniforms.map.value = flatTexture(color);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat); mesh.scale.setScalar(R); group.add(mesh);
      const orbit = orbitLine(el, color, 0.25);
      const b = addBody({ key: name.toLowerCase(), name, kind: rkm > 400 ? 'dwarf planet' : 'asteroid', color, radius: R, viewDist: Math.max(R * 30, 2e-7), pos: new THREE.Vector3(), group, el, fact, small: true, layer: 'dwarfs', orbit,
        update(jd) { positionAt(el, jd, b.pos); group.position.copy(b.pos); },
        info: () => [['Distance from Sun', distance(b.pos.length())], ['From Earth', distance(b.pos.distanceTo(byKey.earth.pos))], ['Year', period(periodDays(el.a))],
          ['Radius', rkm < 10 ? rkm + ' km' : Math.round(rkm).toLocaleString('en-US') + ' km'], ['Orbit', 'a ' + el.a.toFixed(2) + ' AU · e ' + el.e.toFixed(3)]] });
    }
  }
  const earthAt = (k, jd, out) => (k === 'earth' && byKey.earth ? byKey.earth.posAt(jd, out) : null);
  const fillOrbit = (el, n) => (out, origin) => orbitPath(el, n, { origin, out, through: true });
  function orbitLine(el, color, opacity, n = 720) {   // drawn relative to its body (util.js rebase), re-based in frame()
    const l = rebasedLine(n, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), fillOrbit(el, n));
    l.userData.opacity = opacity; scene.add(l); return l;
  }

  function addComets() {   // every closed-orbit comet as a point; the ones with names, comae and tails are comets.js
    const elliptic = [];
    for (const row of S.comets) { const el = cometElements(row, S.epoch); if (el) elliptic.push(el); }
    // the same shader and uniforms, but its own class switches: packed as class 6, they went out with the asteroid class "Other"
    const cometMaterial = new THREE.ShaderMaterial({ uniforms: { ...uniforms, uShow: { value: CLASS_STYLE.map(() => 1) } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    S.cometPoints = pointsFor(packSmallBodies(elliptic, 6), cometMaterial).points;
  }

  // a picked or searched asteroid becomes a temporary body with its orbit drawn
  const picked = orbitLine({ a: 1, e: 0, i: 0, node: 0, peri: 0 }, '#ffffff', 0.6); picked.visible = false;
  function asteroidBody(n) {
    const [file, idx, label, H, diam, cls] = n, key = 'ast:' + label; if (byKey[key]) return byKey[key];
    const el = elementsOf(file, idx);
    if (!el) {   // its data is still to come: fetched now, whatever the layer, and the asteroid flown to when it lands, unless the view moved on
      const ask = S.pendingNamed = { n, focus: focusOf() };
      whenElements(n).then(ok => {
        if (S.pendingNamed !== ask) return;   // asked for another since
        S.pendingNamed = null;
        if (!(ok && elementsOf(file, idx))) { onNamedFailed(n); return; }
        // the view moved on: not made at all (making it removes the last picked asteroid, which the view may now be riding)
        if (focusOf() === ask.focus) { const b = asteroidBody(n); if (b) onNamed(b); }
      });
      return null;
    }
    for (const old of bodies.filter(x => x.transient && x.key.startsWith('ast:'))) { removeBody(old); scene.remove(old.group); }   // the last picked asteroid (not a comet or the planets of the system you are in)
    const group = new THREE.Group(); scene.add(group);
    const kind = cls === 0 ? 'main-belt asteroid' : (CLASSES[cls] || 'asteroid').replace(/s$/, '').replace(/ & beyond$/, ' object').toLowerCase();
    const b = addBody({ key, name: label, kind, color: '#e6d6b8', radius: (diam || 1) / 2 * KM_AU, pos: positionAt(el, uniforms.uDays.value + S.epoch, new THREE.Vector3()), group, el, small: true, transient: true, layer: 'asteroids',
      // Apophis: its own Horizons track (core/whereis.js TRACKS) round the Earth on screen through the 2029 flyby; the
      // white line is the orbit in force (trackOrbit: the one it leaves the flyby on), and past the track's end it moves on that
      update(jd) {
        const o = b.track && trackOrbit(b.track, el, jd);
        if (o && o.era !== b.era) { b.era = o.era; b.el = o.el; b.note = o.note; if (picked.userData.body === key) refill(picked, fillOrbit(o.el, 720)); }
        if (!(b.track && trackPosition(b.track, jd, b.pos, earthAt))) positionAt(b.el, jd, b.pos);
      },
      info: () => [['Distance from Sun', distance(b.pos.length())], ['From Earth', distance(b.pos.distanceTo(byKey.earth.pos))], ['Year', period(periodDays(b.el.a))],
        ['Size', diam ? diam + ' km across' : 'unknown (H ' + H + ')'], ['Orbit', 'a ' + b.el.a.toFixed(2) + ' AU · e ' + b.el.e.toFixed(3) + ' · i ' + (b.el.i / DEG).toFixed(1) + '°' + (b.era === 'post' ? ' (since the flyby)' : '')],
        ...(b.track?.closest ? [['Closest to Earth', formatUtc(b.track.closest.jd).slice(0, 10) + ' · ' + Math.round(b.track.closest.km).toLocaleString('en-US') + ' km from its centre']] : []),
        ...(b.note ? [['Past its track', b.note]] : [])] });
    if (TRACKS[label]) fetchAsset(TRACKS[label], 'json').then(t => { b.track = t; }, e => console.warn(label, e));
    refill(picked, fillOrbit(el, 720)); picked.userData.body = key; picked.visible = layerOn('asteroids');
    return b;
  }
  function pickAsteroid(x, y, jd, screenOf) {
    let best = null, bd = 8; const p = new THREE.Vector3();
    for (const n of S.named) {
      const el = elementsOf(n[0], n[1]); if (!el) continue;
      const s = screenOf(positionAt(el, jd, p)); if (!s) continue;
      const d = Math.hypot(s[0] - x, s[1] - y); if (d < bd) { bd = d; best = n; }
    }
    return best ? asteroidBody(best) : null;
  }

  onLayers(() => {
    S.files.forEach((f, i) => { if (f) f.points.visible = layerOn('asteroids') && (i === 0 || S.full); });
    if (S.cometPoints) S.cometPoints.visible = layerOn('comets');
    picked.visible = layerOn('asteroids') && !!byKey[picked.userData.body];   // the picked asteroid's orbit goes with its layer
    CLASSES.forEach((_, i) => { uniforms.uShow.value[i] = layerOn('cls' + i) ? 1 : 0; });
    for (const b of bodies) {
      if (b.layer === 'dwarfs') { b.group.visible = layerOn(b.layer); if (b.orbit) b.orbit.visible = layerOn(b.layer); }
    }
    if (layerOn('asteroids') && S.full && S.files[0]) loadAll();
  });

  function defer(on) { S.defer = on; if (!on && S.full && S.files[0] && layerOn('asteroids')) loadAll(); }

  return {
    /** All 1.57M asteroids (true) or the brightest 300k (false); the second file loads on first use. */
    setFull(on) {
      S.full = on; layer('asteroids').full = on; if (S.files[1]) S.files[1].points.visible = on && layerOn('asteroids'); else if (on && S.files[0] && layerOn('asteroids')) loadAll();
      layer('asteroids').n = S.files[0] ? S.files[0].view.N + (on && S.files[1] ? S.files[1].view.N : 0) : 0; onChange();
    },
    /** Hold the big file back (inside the globe: until the view is actually entered; true, or 'near': until the camera
     *  leaves Earth), or false to let it load now. */
    defer,
    S, load, asteroidBody, namedBody, pickAsteroid, set onChange(fn) { onChange = fn; },
    /** fn(body): a named asteroid asked for before its file had loaded, now made (main.js flies to it). */
    set onNamed(fn) { onNamed = fn; },
    /** fn(named row): that asteroid's data could not be fetched (a dropped connection). */
    set onNamedFailed(fn) { onNamedFailed = fn; },
    update(jd) { uniforms.uDays.value = jd - S.epoch; },
    frame({ camera, camSun, fade }) {
      if (S.defer === 'near' && camSun > LEAVE_EARTH) defer(false);
      uniforms.uPR.value = renderer.getPixelRatio();
      uniforms.uFade.value = (1 - fade(500, 3000, camSun)) * (1 - 0.88 * fade(12, 120, camSun)); // the belt piles into a blob from far out
      // faded out = not drawn: from far out the asteroids land on a few pixels and additive blending serialises them
      // (42 ms a frame from light-years away, 24 ms at 2,000 AU). The faint 1.27M go first: beyond 250 AU they add nothing.
      const drawn = uniforms.uFade.value > 0.002 && layerOn('asteroids');
      for (let i = 0; i < S.files.length; i++) { const f = S.files[i]; if (f) f.points.visible = drawn && (i === 0 || (S.full && camSun < 250)); }
      // the next chunk waiting for the GPU, if its file is being drawn (a hidden one waits: it would all go up in the frame it reappears)
      for (let i = 0; i < uploads.length; i++) if (uploads[i].group.visible) { uploads.splice(i, 1)[0].f(); break; }
      for (const b of bodies) if (b.orbit && b.layer === 'dwarfs') { b.orbit.material.opacity = b.orbit.userData.opacity * (1 - fade(2000, 3e4, camSun)); if (b.orbit.visible) rebase(b.orbit, b.pos, camera); }
      const pb = byKey[picked.userData.body]; if (pb && picked.visible) rebase(picked, pb.pos, camera);
    },
  };
}
