// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// How well a name answers what was typed into the globe's search, so Enter opens the thing meant: "ISS" is the space
// station, not a launch called "...Mission 5", and "etna" is the volcano, not Vietnam. No DOM, so Node tests it.
import { normalize } from '../core/search.js';

/** ALIAS and EXACT names come first, then names with a word that STARTS with the query, then ones that only hold it INSIDE a word.
 *  TOWN is an airport found by the town it serves: "Tokyo" means the city, so a place of just that name goes before it. */
export const ALIAS_HIT = 0, EXACT = 1, STARTS = 2, TOWN = 2.5, INSIDE = 3, NONE = 4;

/** The best match of a query among a thing's names: EXACT, STARTS, INSIDE or NONE. */
export function matchRank(query, ...names) {
  const q = normalize(query), raw = String(query ?? '').trim().toLowerCase();
  let best = NONE;
  for (const name of names) {
    if (!name) continue;
    const n = normalize(name), has = String(name).toLowerCase().includes(raw);
    const r = !q ? (raw && has ? INSIDE : NONE) : n === q ? EXACT : (' ' + n).includes(' ' + q) ? STARTS : has || n.includes(q) ? INSIDE : NONE;
    if (r < best) best = r;
  }
  return best;
}
/** An airport: its whole name EXACT, its own name ("Heathrow") STARTS, its town ("London", also as the name's first word) TOWN. */
export function airportRank(query, name, city) {
  const q = normalize(query), r = matchRank(query, name);
  return r === EXACT ? EXACT : q && (normalize(name).startsWith(q) || matchRank(query, city) <= STARTS) ? TOWN : Math.min(INSIDE, r);
}
/** A place from the geocoder: just that name goes to the front, a longer one ("Tokyo Tower") stays behind the globe's own. */
export const placeRank = (query, name) => { const r = matchRank(query, name); return r === EXACT ? EXACT : Math.min(INSIDE, Math.max(TOWN, r)); };
/** When the query is a town (one of `towns`), things only named after it ("DubaiSat", "New London Ledge Light") rank as its airports do. */
export function townFirst(query, list, towns) {
  if (towns.some(t => matchRank(query, t) === EXACT)) for (const r of list) if (r.kind === 'obj' && r.rank === STARTS) r.rank = TOWN;
  return list;
}
/** Nothing here is surely what was meant: Enter waits for the places, and they are ranked among these results. */
export const unsure = list => !list.some(r => r.kind !== 'note' && r.rank <= STARTS);
/** Results in order of `rank`; equal ones keep their order, and a note (no rank of its own) stays under the result above it. */
export function byRank(list) {
  let last = ALIAS_HIT;
  return list.map(r => ({ r, k: (last = r.rank ?? last) })).sort((a, b) => a.k - b.k).map(x => x.r);
}
