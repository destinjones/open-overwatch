// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// More MCP answers that were wrong and must stay right: a cancelled call and the others sharing its data, prompts on a
// server with tools left out, a ship filter that says how far it looked, years before 100, and a plain globe link.
// The site's data copies are read from this checkout; every other source is a stub (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createOverwatchServer, SITE } from '../mcp/index.mjs';
import { HEAVY } from '../mcp/worker.mjs';
import { parseTime } from '../mcp/words.mjs';

const root = new URL('../', import.meta.url);
const json = v => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
const NOW = Date.parse('2026-11-06T12:00:00Z');
const net = (routes = [], delay = 0) => async url => {
  const u = String(url);
  if (delay) await new Promise(r => setTimeout(r, delay));
  for (const [re, v] of routes) if (re.test(u)) return json(typeof v === 'function' ? v(u) : v);
  if (u.startsWith(SITE)) {
    const f = new URL(u.slice(SITE.length), root);
    if (existsSync(f)) return new Response(readFileSync(f), { status: 200 });
  }
  return new Response('nope', { status: 404 });
};
const serve = (routes, opts = {}) => createOverwatchServer({ fetchImpl: net(routes, opts.delay), now: () => NOW, omit: opts.omit });
const rpc = (server, method, params, opts) => server.handle({ jsonrpc: '2.0', id: 1, method, params }, opts);
const call = async (server, name, args = {}, opts) => (await rpc(server, 'tools/call', { name, arguments: args }, opts)).result;
const text = r => r.content[0].text;

test('mcp fix: cancelling one call does not fail another that shares its data copies', async () => {
  const stray = [], onStray = e => stray.push(e); process.on('unhandledRejection', onStray);
  try {
    for (const [name, args] of [['country_briefing', { country: 'Japan' }], ['eclipses', {}]]) {
      const server = serve([], { delay: 60 }), c = new AbortController();
      const first = rpc(server, 'tools/call', { name, arguments: args }, { signal: c.signal }).catch(e => e), second = call(server, name, args);
      setTimeout(() => c.abort(new Error('cancelled')), 15);
      const r = await second; await first;
      assert.equal(r.isError, false, `${name}: ${text(r)}`);
      if (name === 'eclipses') assert.match(text(r), /Spain|Egypt|Australia/, 'the greatest point on land is named by its country');
      assert.equal((await call(server, name, args)).isError, false, 'and a later call');
    }
    await new Promise(r => setTimeout(r, 30));
    assert.deepEqual(stray, []);
  } finally { process.off('unhandledRejection', onStray); }
});

test('mcp fix: a server with tools left out says so in the prompts and instructions that name them', async () => {
  const server = serve([], { omit: [...HEAVY] });
  const init = (await rpc(server, 'initialize', { protocolVersion: '2025-06-18' })).result;
  assert.doesNotMatch(init.instructions, /night_sky/);
  const get = async (s, name) => (await rpc(s, 'prompts/get', { name, arguments: { place: 'Lisbon', country: 'Chile', from: 'Paris', to: 'Lyon' } })).result.messages[0].content.text;
  assert.match(await get(server, 'sky_tonight'), /does not offer night_sky, solar_system: leave those out/);
  assert.match(await get(server, 'space_now'), /does not offer where_is_satellite, close_approaches:/);
  assert.match(await get(server, 'trip_check'), /does not offer wildfires: leave that out/);
  const full = serve();
  assert.doesNotMatch(await get(full, 'sky_tonight'), /does not offer/);
  assert.match((await rpc(full, 'initialize', { protocolVersion: '2025-06-18' })).result.instructions, /night_sky also gives the Tonight card/);
});

test('mcp fix: a ship filter says when it only looked at the nearest ships', async () => {
  const N = 80, mmsi = i => 230000000 + i;
  const routes = [
    [/api\/ais\/v1\/locations/, { features: Array.from({ length: N }, (_, i) => ({ mmsi: mmsi(i), geometry: { coordinates: [25 + i * 0.005, 60.1] }, properties: { mmsi: mmsi(i), sog: 5, cog: 90, navStat: 0, timestampExternal: NOW - 60e3 } })) }],
    [/api\/ais\/v1\/vessels\/\d+$/, u => { const m = +u.split('/').pop(); return { mmsi: m, name: m === mmsi(70) ? 'SILJA SERENADE' : m === mmsi(3) ? 'NEAR ONE' : 'SHIP ' + m, shipType: 60, timestamp: NOW }; }]];
  const server = serve(routes), where = { lat: 60.1, lon: 25, radius_km: 100 };
  const far = await call(server, 'ships_baltic', { ...where, name: 'Silja' });
  assert.equal(far.isError, false, text(far));
  assert.match(text(far), /^80 ships reported within 100 km[^\n]*; matching 0 among the 60 nearest \(names and kinds are looked up for those only/);
  assert.equal(far.structuredContent.total, 80); assert.equal(far.structuredContent.checked, 60);
  const near = await call(server, 'ships_baltic', { ...where, name: 'near one' });
  assert.match(text(near), /matching 1 among the 60 nearest/); assert.equal(near.structuredContent.ships.length, 1);
  const plain = await call(server, 'ships_baltic', where);
  assert.match(text(plain), /; nearest 15:/); assert.equal(plain.structuredContent.checked, undefined);
});

test('mcp fix: years before 100 are not read as 19xx', async () => {
  assert.equal(new Date(parseTime('0050-01-01')).getUTCFullYear(), 50);
  assert.equal(new Date(parseTime('0099-06-01T00:00Z')).getUTCFullYear(), 99);
  assert.ok(Number.isNaN(parseTime('0050-02-30')));
  assert.equal(parseTime('2026-12-25T21:00:00Z'), Date.UTC(2026, 11, 25, 21)); assert.equal(parseTime('2024-02-29'), Date.UTC(2024, 1, 29));
  assert.ok(Number.isNaN(parseTime('2023-02-29')));
  assert.equal(parseTime('2026-01-01T00:00:00.250+02:00'), Date.UTC(2025, 11, 31, 22, 0, 0, 250));
  const server = serve();
  for (const [name, args] of [['show_on_globe', { time: '0050-01-01' }], ['solar_system', { time: '0079-08-24' }], ['where_in_space', { body: 'Mars', time: '0026-12-25' }]]) {
    const r = await call(server, name, args);
    assert.equal(r.isError, true, `${name}: ${text(r)}`); assert.doesNotMatch(text(r), /19\d\d-/);
  }
});

test('mcp fix: a plain globe.html link is shown as the whole Earth, with a view the panel takes', async () => {
  const server = serve();
  for (const page of ['globe.html', 'v/0.9.2.18/globe.html']) {
    const r = await call(server, 'show_on_globe', { url: SITE + page });
    assert.equal(r.isError, false, text(r));
    assert.ok(r.structuredContent.url.startsWith(SITE + page + '#') && r.structuredContent.url.length > (SITE + page).length + 3, r.structuredContent.url);
    assert.ok(r.structuredContent.view, 'a decoded view');
    assert.ok(text(r).includes(r.structuredContent.url));
  }
  const kept = await call(server, 'show_on_globe', { url: SITE + 'globe.html#c=10,20,5000000' });
  assert.equal(kept.structuredContent.url, SITE + 'globe.html#c=10,20,5000000');
});
