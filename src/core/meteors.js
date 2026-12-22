// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// The major annual meteor showers (the working list in the International Meteor Organization's 2027 Meteor Shower Calendar,
// table 5). A shower peaks when the Earth reaches the same place in its orbit, so the list gives the Sun's longitude at the
// peak and the date is worked out for each year (283.15° is 2027-01-04 03:25 UT, a day later than the January 3 most
// lists print). ZHR is the rate an observer would see with the radiant overhead under a perfect dark sky. For "tonight": which shower is active or
// coming up, how many you could really see from here (radiant height and the Moon cut the rate), and when to look.
// DOM-free.
import { jdFromMs } from './time.js';
import { earthPosition } from './planets.js';
import { altAz, moonPhase, darkWindow } from './sky.js';
import { compass } from './passes.js';

// [name, peak [the Sun's J2000 longitude (deg), about which month, day], active from [m, d], to [m, d], radiant RA, Dec (deg), ZHR, speed km/s, parent]
export const SHOWERS = Object.freeze(/** @type {Array<[string, [number, number, number], [number, number], [number, number], number, number, number, number, string]>} */ ([
  ['Quadrantids', [283.15, 1, 4], [12, 28], [1, 12], 230, 49, 80, 41, 'asteroid 2003 EH1'],
  ['Lyrids', [32.32, 4, 22], [4, 14], [4, 30], 271, 34, 18, 49, 'comet Thatcher'],
  ['Eta Aquariids', [45.5, 5, 6], [4, 19], [5, 28], 338, -1, 50, 66, "Halley's Comet"],
  ['Southern Delta Aquariids', [128, 7, 31], [7, 12], [8, 23], 340, -16, 25, 41, 'comet 96P/Machholz'],
  ['Perseids', [140, 8, 13], [7, 17], [8, 24], 48, 58, 110, 59, 'comet Swift-Tuttle'],
  ['Draconids', [195.4, 10, 9], [10, 6], [10, 10], 263, 56, 5, 20, 'comet Giacobini-Zinner'],
  ['Orionids', [208, 10, 21], [10, 2], [11, 7], 95, 16, 20, 66, "Halley's Comet"],
  ['Leonids', [235.27, 11, 18], [11, 6], [11, 30], 152, 22, 15, 71, 'comet Tempel-Tuttle'],
  ['Geminids', [262.2, 12, 14], [12, 4], [12, 20], 112, 33, 150, 35, 'asteroid 3200 Phaethon'],
  ['Ursids', [270.7, 12, 22], [12, 17], [12, 26], 217, 76, 10, 33, 'comet Tuttle'],
]).map(([name, peak, from, to, ra, dec, zhr, kms, parent]) => ({ name, peak, from, to, ra, dec, zhr, kms, parent })));

const DAY = 86400e3;
/** The UTC date (ms, 00:00) of month/day in the year that makes it nearest to `ms`. */
function nearest([m, d], ms) {
  const y = new Date(ms).getUTCFullYear();
  return [y - 1, y, y + 1].map(Y => Date.UTC(Y, m - 1, d, 12)).sort((a, b) => Math.abs(a - ms) - Math.abs(b - ms))[0];
}
/** @type {Map<string, number>} */
const peaks = new Map();
/** The peak nearest to ms: the instant (ms) the Sun's J2000 longitude passes the shower's, a few steps from its usual date. */
function peakNear(s, ms) {
  const [lon, m, d] = s.peak, t0 = nearest([m, d], ms), key = s.name + t0;
  let t = peaks.get(key);
  if (t == null) {
    t = t0;
    for (let i = 0; i < 5; i++) { const E = earthPosition(jdFromMs(t)), off = (lon - Math.atan2(-E.y, -E.x) * 180 / Math.PI + 900) % 360 - 180; t += off / 0.98565 * DAY; }
    peaks.set(key, t = Math.round(t / 60e3) * 60e3);
  }
  return t;
}
/** Is ms inside the active window (which may wrap past New Year)? */
function active(s, ms) {
  const p = peakNear(s, ms), f = nearest(s.from, p), t = nearest(s.to, p);
  return ms >= Math.min(f, p) && ms <= Math.max(t, p) + DAY;
}

/**
 * Showers active now, or peaking within `ahead` days, for an observer at lat/lon. Each:
 * { name, peakMs, days (to the peak, <0 = past), nights (whole local nights to the peak night: 0 = tonight), active, zhr,
 *   peakNoon (ms: the local noon before the peak night), rate (an honest per-hour estimate from here tonight, 0 if not active yet), ratePeak (the same on the peak night), bestMs,
 *   radiantAlt, dir, moonLit, text }. Sorted by peak. The peak night is the local night whose midnight is nearest the peak
 *   instant; bestMs is in tonight's dark hours while the shower is active, and in the peak night's before that.
 */
export function showersFor(lat, lon, ms, { ahead = 21, time = t => new Date(t).toISOString().slice(11, 16) + ' UTC', minLeft = 0 } = {}) {
  const out = [];
  // local nights: each is named for the evening it starts; local solar midnight is at 00:00 UT - lon/15 h
  const nightOf = t => Math.floor((t + lon * 240e3 - DAY / 2) / DAY), midnightOf = n => (n + 1) * DAY - lon * 240e3;
  // "tonight" is the night whose dark hours come next: in the morning that is already the coming evening's
  const dark = darkWindow(lat, lon, ms, { minLeft }), tonight = nightOf(dark ? dark.start : ms);
  for (const s of SHOWERS) {
    const peakMs = peakNear(s, ms), days = (peakMs - ms) / DAY, on = active(s, ms);
    if (!on && !(days > 0 && days <= ahead)) continue;
    // the radiant through the coming night (or the peak night if that's ahead): highest while it's dark
    const peakNoon = midnightOf(nightOf(peakMs)) - DAY / 2, nights = nightOf(peakMs) - tonight;
    const night = on ? dark : darkWindow(lat, lon, Math.max(ms, peakNoon));
    let best = null, bestAlt = -90;
    if (night) for (let t = night.start; t <= night.end; t += 15 * 60e3) { const jd = jdFromMs(t), a = altAz(s, lat, lon, jd).alt; if (a > bestAlt) { bestAlt = a; best = t; } }
    const sinAlt = Math.max(0, Math.sin(bestAlt * Math.PI / 180)), moon = moonPhase(ms), moonPeak = moonPhase(peakMs);
    // 0.6: a suburban sky, not a perfect one. Rates fall away from the peak (a rough triangle over ~4 days each side)
    const ratePeak = Math.round(s.zhr * sinAlt * (1 - 0.6 * moonPeak.lit) * 0.6);
    const rate = on ? Math.round(ratePeak * Math.max(0.1, 1 - Math.min(1, Math.abs(days) / 4) * 0.9) * (1 - 0.6 * moon.lit) / (1 - 0.6 * moonPeak.lit)) : 0;
    const dir = best ? compass(altAz(s, lat, lon, jdFromMs(best)).az) : '';
    const peakDay = nights === 0;
    const when = peakDay ? 'peaks tonight' : nights === 1 ? 'peaks tomorrow night' : nights > 1 ? `peaks in ${nights} nights` : nights === -1 ? 'peaked last night (still near its best)' : `peaked ${-nights} nights ago`;
    const howMany = peakDay ? `up to ~${Math.max(1, ratePeak)} an hour from here` : on && nights > 0 ? `~${Math.max(1, rate)} an hour from here tonight, up to ~${Math.max(1, ratePeak)} on the peak night`
      : on ? `~${Math.max(1, rate)} an hour from here tonight, fading` : `up to ~${Math.max(1, ratePeak)} an hour from here on the peak night`;
    const lit = peakDay || on ? moon.lit : moonPeak.lit;
    let text;
    if (!night) text = `${s.name} ${when}, but there's no dark sky here to see them.`;
    else if (bestAlt < 10) text = `${s.name} ${when}: the radiant stays below the horizon from here, so you'll see few or none.`;
    else text = `${s.name} ${when}: ${howMany}, best ${on && !peakDay ? 'tonight ' : ''}around ${time(best)} with the radiant ${Math.round(bestAlt)}° up in the ${dir}. Look anywhere: they streak across the whole sky.${lit > 0.6 ? ' The bright Moon washes out the faint ones.' : lit < 0.25 ? ' A dark Moon helps.' : ''}`;
    out.push({ name: s.name, peakMs, peakNoon, days, nights, active: on, zhr: s.zhr, rate, ratePeak, bestMs: best, radiantAlt: bestAlt, dir, moonLit: lit, kms: s.kms, parent: s.parent, ra: s.ra, dec: s.dec, text });
  }
  return out.sort((a, b) => a.peakMs - b.peakMs);
}

/** Showers active at ms (for marking radiants in look-up mode). */
export const activeShowers = ms => SHOWERS.filter(s => active(s, ms));
