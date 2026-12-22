// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// "Can a visitor reach it?" for the layout checks (layout.spec.mjs): every visible control inside the given boxes lies
// inside the window and is the topmost thing at its middle, or can be scrolled to inside a box of its own; nothing makes
// the page scroll sideways. The answer is a list of plain sentences, so a failure names what is wrong and what covers it.
import { expect } from '@playwright/test';

/** Runs in the page. `min` is how many controls each box must show, so an empty or missing box is not a pass. */
function problems({ roots, min }) {
  const W = document.documentElement.clientWidth, H = innerHeight, out = [];
  const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : '')) + ` "${(e.getAttribute('aria-label') || e.textContent || e.title || '').trim().replace(/\s+/g, ' ').slice(0, 24)}"`;
  const shown = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const sw = document.documentElement.scrollWidth;
  if (sw > W + 1) out.push(`the page scrolls sideways: ${sw} px in ${W}`);
  const pageScrolls = document.documentElement.scrollHeight > H + 1 && ![document.documentElement, document.body].some(e => /hidden|clip/.test(getComputedStyle(e).overflowY));
  for (const sel of roots) {
    const root = document.querySelector(sel);
    if (!root || !shown(root)) { out.push(`${sel} is not shown`); continue; }
    const b = root.getBoundingClientRect(), pinned = getComputedStyle(root).position === 'fixed';
    if (b.left < -1 || b.right > W + 1) out.push(`${sel} spans ${Math.round(b.left)}..${Math.round(b.right)} of ${W} px across`);
    if (pinned && (b.top < -1 || b.bottom > H + 1)) out.push(`${sel} spans ${Math.round(b.top)}..${Math.round(b.bottom)} of ${H} px down`);
    const ctl = 'a[href],button,input:not([type=hidden]),select,summary';
    let seen = 0;
    for (const e of [...(root.matches(ctl) ? [root] : []), ...root.querySelectorAll(ctl)]) {
      if (!shown(e)) continue;
      const r = e.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
      let loose = pageScrolls && !pinned && getComputedStyle(e).position !== 'fixed', away = false;   // away: scrolled out of a box that scrolls: reachable, and nothing to test now
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p), q = p.getBoundingClientRect();
        if (/auto|scroll/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1 && (x < q.left + 1 || x > q.right - 1)) away = true;
        if (/auto|scroll/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 1 && (y < q.top + 1 || y > q.bottom - 1)) away = true;
        if (s.position === 'fixed') loose = false;
      }
      if (loose && (y < 0 || y > H)) away = true;   // further down a page that scrolls
      if (away) continue;
      if (x < 0 || x > W || y < 0 || y > H) { out.push(`${name(e)} is off the screen, its middle at ${Math.round(x)},${Math.round(y)} of ${W}x${H}`); continue; }
      const t = document.elementFromPoint(x, y);
      if (t && t !== e && !e.contains(t) && !(/** @type {any} */ (e).labels && [.../** @type {any} */ (e).labels].some(l => l.contains(t)))) { out.push(`${name(e)} is covered by ${name(t)}`); continue; }
      seen++;
    }
    if (seen < min) out.push(`${sel}: ${seen} controls in reach, at least ${min} expected`);
  }
  return out;
}

/** Waits (panels slide in) until every control in `roots` is within reach; `where` names the size in the failure. */
export async function expectReachable(page, where, roots, { min = 1, timeout = 20000 } = {}) {
  await expect.poll(() => page.evaluate(problems, { roots, min }), { message: `${where}: ${roots.join(', ')}`, timeout, intervals: [100, 250, 500, 1000] }).toEqual([]);
}
