# Developing Open Overwatch

How to run the project, test it, render it headless, add a layer to the globe or the 2D map, add an MCP tool, and how
a change gets from your editor to the website. Pointers go to the code; the reasons behind most decisions are in
[NOTES.md](NOTES.md) (one section per area), the structure in [ARCHITECTURE.md](ARCHITECTURE.md), every shared core
module in [CORE.md](CORE.md), the data in
[DATA_SOURCES.md](DATA_SOURCES.md), the link format in [LINK_FORMAT.md](LINK_FORMAT.md) and the phone tooling in
[TESTING.md](TESTING.md).

## Contents

1. [The shape of the project](#1-the-shape-of-the-project)
2. [Running it](#2-running-it)
3. [Tests](#3-tests)
4. [Rendering headless (globe_shot)](#4-rendering-headless-globe_shot)
5. [Adding a layer to the 3D globe](#5-adding-a-layer-to-the-3d-globe)
6. [Adding a layer to the 2D map](#6-adding-a-layer-to-the-2d-map)
7. [Feeds that send no CORS headers: the relays](#7-feeds-that-send-no-cors-headers-the-relays)
8. [Adding an MCP tool](#8-adding-an-mcp-tool)
9. [Data built offline](#9-data-built-offline)
10. [Publishing](#10-publishing)
11. [House rules](#11-house-rules)

## 1. The shape of the project

A static site with no build step. Each page loads ES modules straight from `src/`; third-party libraries come from a
CDN, pinned to exact versions (CesiumJS 1.146 and satellite.js 5.0.0 as classic scripts in `globe.html`, three.js via an
import map in `solar.html`, Leaflet in `open-overwatch.html`), each with an `integrity` hash, and every page carries a
Content-Security-Policy `<meta>`: after editing an inline `<script>` run `node brand/tools/sri.mjs --csp` (docs/NOTES.md,
"Supply chain"). The satellite workers (globe and 2D map) load satellite.js from the site's own copy,
`src/vendor/satellite.min.js`, because `importScripts` checks no hash; `test/sri.test.mjs` checks it is byte for byte
the file `globe.html` pins.

| Path | What |
|---|---|
| `index.html`, `about.html`, `guide.html` | landing page, creator page, user guide (plain HTML + CSS) |
| `globe.html` → `src/globe/` | the 3D globe; `main.js` wires everything, `window.OO3D` is the console handle |
| `solar.html` → `src/solar/` | Solar System to cosmic web; `window.OOSS` |
| `open-overwatch.html` → `src/map/` | the 2D map; `window.OW` |
| `tonight.html` → `src/sky/main.js` | the Tonight card without the globe (reuses `src/globe/tonight.js`) |
| `src/core/` | shared code with **no DOM and no three.js/Cesium imports**, so Node can test it ([CORE.md](CORE.md)) |
| `src/app/` | the shell every page loads (`shell.js`): the installable app (`pwa.js`), the accessibility layer (`a11y.js`), touch hints and the long press (`gestures.js`, `spot.js`); `window.OOApp` |
| `sw.js`, `offline.html`, `manifest.webmanifest` | the service worker (offline copy, updates), the page shown offline with nothing saved, the app manifest |
| `mcp/` | the MCP server (Node; stdio, or Streamable HTTP on your own machine) |
| `relay/` | the public relay, a Cloudflare Worker |
| `mcp-worker/` | the MCP server as a remote endpoint on Cloudflare Workers (wrangler config and entry; the code is `mcp/worker.mjs`) |
| `serve.js`, `serve.py` | the local helper: static files + a locked-down relay |
| `brand/tools/` | data builders, render and test tools |
| `data/` | data built offline (and, on the website, feed copies made by the site build) |
| `test/` | `node --test`; fixtures in `test/fixtures/` |

Conventions that hold everywhere (from ARCHITECTURE.md): the space frame is heliocentric ecliptic J2000 in AU, time is
a Julian Date, angles are radians inside functions; core functions write vectors into an `out` object instead of
allocating.

## 2. Running it

ES modules don't load from `file://`, so serve the folder:

```bash
node serve.js
```

That serves the repository on `http://127.0.0.1:8787/` (Python: `python3 serve.py`; Windows: `Start Open
Overwatch.bat`, which picks whichever you have and opens the 2D map). Pages: `/index.html`, `/globe.html`,
`/solar.html`, `/open-overwatch.html` ("Enter silent" skips the audio prompt), `/tonight.html`.

`OW_PORT=8788 node serve.js` runs a second helper on another port. Several sessions or worktrees may share this PC: a
server already on 8787 can be serving a different copy of the site, so check which folder it serves before trusting
what you see.

In Claude Code's desktop app the preview configurations in `.claude/launch.json` (`open-overwatch`,
`open-overwatch-8788`, `open-overwatch-8789`) start the same helper.

Console handles for poking at a running page:

```js
OO3D.Sats.list.length          // the globe's satellites
OO3D.viewer.scene.requestRender()
OOSS                           // the Solar System view
OW.Sats.reload()               // the 2D map pauses feeds in hidden tabs: drive them by hand when testing
```

A hidden browser tab runs at 0 fps; drive frames with `OO3D.viewer.render()` when testing in a background pane.

On the local helper the service worker stays **off** (several copies of the site share `localhost:8787`, and a cached
copy would hide your changes): `?sw=1` turns it on for that browser and `?sw=0` turns it off and removes it.
`?hints=1` shows the first-run touch hints again.

### The MCP server

```bash
npm install                                          # once: satellite.js, the one dependency
node mcp/server.mjs --site http://localhost:8787/    # links and the chat panel point at your local copy
```

`node mcp/server.mjs --http 8793` serves Streamable HTTP on `http://127.0.0.1:8793/mcp` instead of stdio (your own
machine only; `--allow-origin` lists web origins that may call it). `node mcp/server.mjs --version` prints the version. See [mcp/README.md](../mcp/README.md) for installing it into an MCP
client.

`mcp-worker/` deploys the same server to Cloudflare Workers for claude.ai and ChatGPT connectors (deployed 2026-10-13 on
the owner's account and not redeployed since, so later server changes are not live there; a redeploy is a production
change and needs the owner's OK; steps in [mcp-worker/README.md](../mcp-worker/README.md)). `npx wrangler deploy --dry-run --outdir dist` there builds the bundle
without uploading; `npx wrangler dev` runs it in a local workerd.

## 3. Tests

```bash
node --test
```

Runs every `test/*.test.mjs` with Node's own runner: 114 files and 1,051 tests on 2026-10-17 (the `# tests` line at
the end of the output; the whole run took about 14 s on the owner's PC). No dependencies except
`satellite.js` (`npm install` once): without it the MCP satellite tests are skipped with a note and the sky-page ISS
checks are left out, but `india.test.mjs` and the licence test fail. What they cover:

| File | Checks |
|---|---|
| `core.test.mjs` | time, units, Kepler, planets and the Moon against JPL Horizons fixtures |
| `moons.test.mjs`, `orientation.test.mjs`, `eclipse.test.mjs`, `sky.test.mjs`, `passes.test.mjs` | moons, device orientation, eclipse shadows, the night sky, satellite passes |
| `tle.test.mjs`, `socrates.test.mjs` | element-set sources and parsing; close-approach CSV |
| `geo.test.mjs`, `measure.test.mjs`, `borders.test.mjs`, `route.test.mjs` | great circles and dead reckoning; WGS84 distances and areas against GeographicLib; the country lookup; routes |
| `viewlink.test.mjs`, `scene.test.mjs` | share links and Director scenes: round trips, hostile input refused |
| `voice.test.mjs` | voice command parsing, the main commands in Hindi, and which language the recogniser listens in |
| `gfs.test.mjs`, `wxmodels.test.mjs`, `grib2.test.mjs`, `aec.test.mjs`, `contour.test.mjs`, `wxload.test.mjs`, `wxpaint.test.mjs` | the weather timeline, the GFS and ECMWF files, GRIB2 decoding (simple, complex, JPEG 2000, CCSDS) checked against eccodes, model fields, isobars; loading a moment (runs, retries, blending, the decoded-hours cache) and how fields are drawn, for both views |
| `solar.test.mjs` | comets on any conic and their magnitudes, spacecraft tracks (Juno around Jupiter through its perijoves), the "where is it now?" search, Solar System links and sky positions, against JPL Horizons |
| `syzygy.test.mjs` | eclipses and lunar occultations 2026-2030: the Sun and Moon fit against Horizons, the eclipses against NASA's canon and the globe's own eclipse code, occultations against published predictions |
| `roadtiles.test.mjs`, `traffic.test.mjs`, `gtfsrt.test.mjs` | vector tiles and roads, the traffic model, GTFS-RT |
| `ais.test.mjs`, `bikes.test.mjs`, `transit.test.mjs`, `transitfeeds.test.mjs`, `hslrt.test.mjs`, `hazards.test.mjs`, `fireclusters.test.mjs`, `radio.test.mjs`, `campose.test.mjs`, `ascent.test.mjs` | the feeds' parsers and the models built on them |
| `feeds.test.mjs`, `cables.test.mjs`, `cameras.test.mjs`, `camerasnear.test.mjs`, `aircraft.test.mjs` | the shared feed parsers (quakes, EONET, cyclones, GDACS, aurora, cables, cameras, aircraft records) the 2D map, the globe and the MCP server all use |
| `aviation.test.mjs`, `acinfo.test.mjs` | aircraft classes, adsbdb answers and route fits, ICAO address blocks, weather aloft, airport boards, runways, trails, the card and board words both views share; the adsbdb client (queue, cache, rate limit) |
| `osmtiles.test.mjs`, `overpass.test.mjs` | buildings, military areas and plate readers from vector tiles; the polite Overpass client |
| `eclipselocal.test.mjs`, `solarsys.test.mjs` | eclipses from a place against NASA's, the planets from Earth |
| `pwa.test.mjs`, `sw.test.mjs`, `spot.test.mjs`, `a11y.test.mjs` | the installable app's decisions, the service worker in a fake worker, the long-press spot card, and the accessibility check on every page |
| `ops.test.mjs`, `inject.test.mjs`, `regress.test.mjs` | MGRS and the voice commands of the Ops pack; hostile input in numbers, ids and HTML stays harmless; regressions from the code reviews |
| `relay.test.mjs` | the Cloudflare Worker against a stand-in upstream |
| `mcp.test.mjs` | the MCP server: protocol, argument checks, every tool against canned answers, a stdio round trip, the HTTP transport |
| `npmpack.test.mjs` | the npm package: `npm pack --dry-run --json` holds exactly what `mcp/server.mjs` imports (plus README, LICENSE, NOTICE), the bin's shebang, and `mcp/server.json` (the MCP Registry entry) against `package.json` |
| `mcpworker.test.mjs` | the MCP server as a Cloudflare Worker, in Node: tokens, CORS, the free plan's tools, the Cache API between requests and isolates, the subrequest budget, the rate limit, a Node-free import graph |
| `ocean.test.mjs` | the sea and air feeds against answers captured on 2026-10-13: NDBC buoys, stations and a DART file; CO-OPS gauges, a level and tide predictions; GIBS colour maps read back from a pixel; Open-Meteo air quality; the cards' words |
| `wxpoint.test.mjs`, `whereis.test.mjs` | the weather at a point (tendency, Beaufort, CAPE, sea state, model agreement); "where is it now" (byte-range asteroid elements against the whole file, the quick search, H-G magnitudes) |
| `docs.test.mjs` | these docs against the code: layer ids, link parameters, voice examples, band buttons, core modules and their exports |
| `fuzz.test.mjs` | fuzz and property tests of the decoders of untrusted bytes (GRIB2, AEC, JPEG 2000, vector tiles, GTFS-RT, METAR/TAF, MQTT, the text feeds), each in a worker with a deadline, and the regressions they found; `OO_FUZZ=1` for 50 times the cases ([TESTING.md](TESTING.md#fuzz-tests)) |
| `license.test.mjs` | the licence check of the dependency tree (`brand/tools/license_check.mjs`): SPDX expressions against the allowlist |
| `e2esupport.test.mjs` | the browser tests' machinery without a browser: the PNG codec and picture comparison, every feed fixture read by the real parsers, which URL gets which fixture |
| `relayhosts.test.mjs`, `airgrid.test.mjs`, `globesite.test.mjs`, `poll.test.mjs` | the relay host lists agree (`PUBLIC_RELAY_HOSTS` = the Worker's table ⊆ `NEEDS_RELAY` ⊆ both helpers, no dead entries) and the Worker's own refusal is told apart from a feed's 403; the 2D map's 250 nm aircraft grid and that no aircraft feed goes through the website's relay; the globe on the published site (a refused host stops for the visit, no 0 shown for aircraft no feed sent); feed timers that rest in a hidden tab |
| `globesearch.test.mjs` | the globe's search order (`src/globe/searchrank.js`: what was meant comes first) and source checks for the December 2026 fixes that need a browser to run |
| `globeux.test.mjs`, `quality.test.mjs` | the globe's boot watchdog, push-to-talk's Space guard and the phone layout's CSS; the graphics levels (render scale, FXAA, limb halo, cloud taps), the automatic step-down, Starlink off by default on phones |
| `ecfvel.test.mjs`, `decay.test.mjs`, `smallbodies.test.mjs` | the satellite workers' Earth-fixed velocity from one SGP4 run (on `src/vendor/satellite.min.js`, so no npm install); re-entry windows against published re-entries (Tiangong-1, GOCE); the packed small-body format (near-parabolic comets stay below e = 1) |
| `darksky.test.mjs`, `lightpollution.test.mjs`, `deepsky.test.mjs`, `spaceweather.test.mjs`, `alerts.test.mjs` | dark skies in words and the nearest darker sky; the light pollution grid at known places; the OpenNGC catalogue and what is up tonight; SWPC's Sun data from captured answers; reminders that fire once, on time or late after the tab slept |
| `earthnow.test.mjs`, `history.test.mjs`, `tlearchive.test.mjs` | the Earth-now sums from captured USGS, SWPC and EONET answers; time travel (the quake catalogue by day, storms where they were, past element sets); the site build's element-set archive |
| `metar.test.mjs`, `eta.test.mjs` | METAR and TAF decoding against AWC's own decode of 191 METARs and 41 TAFs; arrival estimates and the runway history read from trails, on Denver's runways |
| `provenance.test.mjs`, `liveprov.test.mjs`, `export.test.mjs` | confirmed, reported and stale, with the data time as the age; agreeing reports across feeds (aircraft, quakes, storms); the CSV, GeoJSON and KML exports |
| `sri.test.mjs`, `localpaths.test.mjs` | the supply chain: CDN files at exact versions with matching hashes, a CSP on every page that matches its inline scripts, workers loading only `src/vendor/`; no local home folder in any published file |
| `release.test.mjs`, `sitebuild.test.mjs`, `sitebudget.test.mjs` | the download zip's file list against what the pages fetch and link to, and `Publish Update.bat` catching up with `origin/main` before it tags and undoing the tag when the push fails; the site build's fallbacks (news, TLE ages) and the sitemap's git dates; the Pages budget (the newest 6 releases under `/v/<tag>/`, the dev-only folders off the site) |
| `sitepages.test.mjs` | the folder pages wired into the site: `teach/` and the `sky/` stand-ins linked from the pages that should name them, in the sitemap index, the service worker, the zip and the CSP and accessibility checks |
| `whatsnew.test.mjs` | the What's new card and the install sheet's images; it fails when a version has a CHANGELOG.md heading but no date in `src/core/whatsnew.js` |
| `landing.test.mjs`, `india.test.mjs` | the landing pages promise only what the website shows (live aircraft only with the download), no hand-kept numbers, lighter on phones; the India page's links, both languages, no tracking, and its ISRO mission links (date-sensitive, below) |
| `launches.test.mjs`, `myplace.test.mjs`, `habitable.test.mjs` | Launch Library 2's precision codes, the end of the period an imprecise launch time names and how long a launch stays listed; the visitor's kept place on the 2D map (the device's fix or a picked spot, 0.01°, 24 h, never an IP lookup); habitable zones against the exoplanet catalogue the Solar System view ships |
| `dateline.test.mjs`, `mcpgeo.test.mjs`, `volcanoes.test.mjs` | the hazard layers across 180° (one storm either side of the line, fire tiles from both sides, one fire); the MCP tools' geography (places round the antimeridian, Russia's briefing, the local day at UTC+12 to +14 and on clock-change days, a Pacific path's camera, camera pictures under one deadline, satellite lookups); volcano heights in metres only |
| `globecards.test.mjs`, `globeaviation.test.mjs`, `tonightcard.test.mjs` | the globe's details card (close means stop for the near-miss HUD, a flyby's scale view, a launch replay and a re-entry corridor; focus goes back; Look up no longer floods screen readers); the globe's aviation edges (a geometric altitude only, a declared emergency, AWC's empty 204 answer, the model-wind fallback); the Tonight card for keyboard and screen-reader users and its "look up now" nudges, run with a mocked clock |
| `mapfeeds.test.mjs`, `mapphones.test.mjs`, `solarui.test.mjs` | the 2D map's feed layers (the pieces with logic lifted from the source and run); the 2D map on phones and for keyboards (sheets, live cards, the splash and welcome, touch sizes, no IP location); the Solar System page's phone, keyboard and failure handling against a fake DOM |
| `skypages.test.mjs`, `teach.test.mjs`, `attribution.test.mjs` | the city sky pages built for three fixture cities on a fixed date and read back (titles, canonical and hreflang pairs, a hostile name escaped, the JSON-LD, CSP and accessibility, the size budget, the numbers against `src/core`), the city list and the deploy step; the teachers page (every activity complete, every link decodes and opens a page that exists, its facts against the data, the citation); credits, licences, privacy notices and public claims against the code |
| `serve.test.mjs`, `installsmoke.test.mjs` | both local helpers started for real on a spare port (a NUL byte in a path is a 400, the same MIME types, the `/aisstream` tunnel passes frames untouched and never logs the key); the install test's helper on this checkout (release.yml's zip step, the crawl, every page and file served, the MCP round trip) and the 1280x640 social preview image |

The tests of `.github/build_site.py` (`sitebuild`, `sitebudget`, `tlearchive`) run it in Python with the network
replaced by a fake, and are skipped when no Python is installed.

**One check reads the real date.** `test/india.test.mjs` warns, without failing, from two weeks before an ISRO track it
links to runs out (its `end_jd` in `data/solar/spacecraft.json`), and `test/solar.test.mjs` from 60 days before for every craft
still flying: a `WARNING` diagnostic in the test output that
names the refresh, `python brand/tools/make_spacecraft.py --only "Chandrayaan-2,Aditya-L1"` (JPL Horizons, a few
requests: downloading is the owner's call). After that date the India page's "now" links show the craft with no
published position until the data is rebuilt and republished.

Run one file with `node --test test/measure.test.mjs`. CI (`.github/workflows/ci.yml`) runs on every push: a syntax
check of every module and tool (`node --check`, `py_compile`), a check that every `src/…` module a page loads exists,
the accessibility check (`node brand/tools/a11y_check.mjs`: names, alt text, labels, ids, colour contrast on every
page), then `npm ci`, `npm audit`, the licence check and the tests with a coverage floor (below); a second job runs the
browser tests (`npx playwright test`). A new page goes into `PAGES` in `a11y_check.mjs`, the lists in
`test/a11y.test.mjs` and `PAGES` in `sw.js` (so it works offline), and loads `src/app/shell.js`. A page in a folder of
its own (as `teach/` is) also needs its `<url>` in `sitemap-pages.xml`, `PAGES` in `brand/tools/sri.mjs` (the CSP
check) and the copy step of `release.yml` (`test/sitepages.test.mjs` checks all of them for `teach/` and `sky/`).

**When to add a test.** Anything in `src/core/` gets one, in the file for its area (or a new `test/<area>.test.mjs`), and a section in
[CORE.md](CORE.md).
Prefer real reference data (Horizons vectors, GeographicLib values, a captured feed answer in `test/fixtures/`) over
numbers the code produced itself. A bug that reached a user gets a line in `regress.test.mjs`.

**End-to-end browser tests** (`e2e/*.spec.mjs`, Playwright, a dev dependency): `npm run e2e` opens every page in headless
Chromium against `serve.js` on port 8805 with the live feeds stubbed (CelesTrak refused, the rest from
`e2e/support/feeds.mjs`), clicks through the main controls and panels, zooms the globe out to the
Solar System and back, checks phone layouts and compares five still views with
small reference pictures in `e2e/snapshots/`. CI runs them as their own job. A change to a page's controls may need its
spec updated; see [TESTING.md](TESTING.md#end-to-end-browser-tests-playwright-in-ci).

**Security and coverage checks.** CI's test job also runs:

- `npm audit --audit-level=high`: fails on a high or critical advisory anywhere in the tree. Dev dependencies
  (Playwright) are included on purpose: CI runs them, and today the tree has no advisories at all.
- `node brand/tools/license_check.mjs`: every package in the production tree (from `package-lock.json`, licences read
  from `node_modules`) must be MIT, ISC, BSD-2/3-Clause, Apache-2.0, 0BSD, CC0-1.0 or BlueOak-1.0.0; SPDX `OR`/`AND`
  are understood; a missing or unknown licence fails. satellite.js 5.0.0 is MIT. `--dev` checks Playwright too
  (Apache-2.0).
- `npm run coverage`: the whole suite with Node's coverage over `src/core/` and `mcp/` only, failing below the floors
  in `package.json` (lines 96, branches 83, functions 91; measured 2026-10-17: 99.4 / 85.0 / 94.9). Node 22 reads the
  floors as whole numbers, so keep them integers; raise them when coverage rises. Node only counts files a test
  imports, so a new core module with no test doesn't lower the number: give it a test anyway.

**Type check and lint** (dev dependencies only; nothing is built, and none of it runs on the site or ships in the zip
or the .mcpb). `npm run typecheck` runs TypeScript as a checker (`tsconfig.json`: `checkJs`, `noEmit`) over
`src/core/`, `mcp/` and `test/helpers/`, and over the two core workers on their own (`tsconfig.workers.json`, the only
one with the WebWorker names): it reads the JSDoc, so a wrong argument count, a misspelt property or an option a
function doesn't take fails. When it complains about an options object, give the function a `@param {{ … }} [opts]`
line rather than an `any`; a typed constant (`/** @type {[string, RegExp][]} */`) settles arrays of pairs. `npm run
lint` runs ESLint (`eslint.config.mjs`) over `src/`, `mcp/`, `test/`, `e2e/`, `brand/tools/`, `relay/`, `sw.js` and
`serve.js` with bug rules only (undefined names with each folder's real globals, duplicate keys, unreachable code,
constant conditions, self-assignment, switch fall-through; unused variables warn) and no style rules. A name a page
puts on `window` before the modules run (Leaflet's `L`, `satellite`) goes in the config's lists, not in a disable
comment. Both run in CI's test job.

**The clean-machine install test** (`.github/workflows/install-test.yml`) checks what a new user downloads, on fresh
Linux, Windows and macOS runners: the download zip unzipped as a person would (Expand-Archive on Windows), `node
serve.js` with no npm install, and every page, every local file the pages load, the data files and one file from each
texture and model folder the zip copies must answer 200; and the `npm pack` tarball installed into an empty folder, its
`open-overwatch-mcp --version` and an MCP initialize and tools/list round trip over stdio. It runs when a release is
published (or the Release workflow finishes), by hand from the Actions tab (`latest`: the newest release's zip;
`build`: a zip built from the branch with release.yml's own step) and on pushes to `ci-e2e`. Its helper runs on your
own machine too, with no browser:

```bash
node test/helpers/installsmoke.mjs site .                       # serve this checkout and fetch everything the pages load
node test/helpers/installsmoke.mjs zip-script > build-zip.sh    # release.yml's "Build the download zip" step as a script
node test/helpers/installsmoke.mjs mcp mcp/server.mjs           # initialize + tools/list over stdio
```

`test/installsmoke.test.mjs` runs the same on this checkout in `node --test`. A new run-time folder in release.yml
needs one of its files in `DATA_FILES` in the helper.

`.github/workflows/codeql.yml` runs CodeQL (JavaScript and the workflows) on pushes and pull requests to `main` and
weekly, skipping `data/`, renders and fixtures; `.github/dependabot.yml` opens weekly grouped updates for npm and the
workflows' actions against `main`. It ignores satellite.js major versions: 7 is ESM only (no build the workers'
`importScripts` or the pages' hashed script tags can load) and from 6 a failed `propagate` returns `null`; the SGP4
numbers are the same (0 m apart on the fixture TLEs), so the move waits for a planned change to both the site and the MCP.

Other browser-level checks (frame rates, the phone journeys, the Android emulator, WebKit) are in [TESTING.md](TESTING.md).

## 4. Rendering headless (globe_shot)

`brand/tools/globe_shot.mjs` renders a page in headless Microsoft Edge on the GPU and saves screenshots. It is the
way to look at the globe without a visible browser (a hidden pane can't render WebGL) and the way to check a change
visually.

```bash
node brand/tools/globe_shot.mjs <out_prefix> <width>x<height> "<js>" [settleSeconds] ["<js2>" settle2 ...]
```

Each `<js>` runs in the page (async is fine), then the page renders for `settleSeconds` (default 6) and
`<out_prefix>_<n>.png` is written. The page is `http://localhost:8787/globe.html` unless `OO_URL` says otherwise, so the
helper must be running.

```bash
# the globe over Europe, then London tilted
node brand/tools/globe_shot.mjs shots/eu 1600x900 "OO3D.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(10, 50, 6e6)})" 8 "document.querySelector('[data-go=ground]').click()" 10

# another page: the Solar System, or this guide
OO_URL=http://localhost:8787/solar.html node brand/tools/globe_shot.mjs shots/solar 1600x900 "" 8
OO_URL=http://localhost:8787/guide.html node brand/tools/globe_shot.mjs shots/guide 1280x2400 "" 2
```

It blocks CelesTrak, OpenSky, the ADS-B networks, USGS and wheretheiss.at: every run is a fresh browser profile with no
cache, and CelesTrak once firewalled this PC's network after a day of renders. Satellites then come from the website's
copy. **Never point automated runs at CelesTrak.** For repeatable lighting, pin the clock first
(`OO3D.viewer.clock.multiplier = 0`). It prints the GPU it got; a software renderer means the picture and the speed are
not representative.

The other tools in `brand/tools/` follow the same pattern: `perf.mjs` (frame rates), `zoomtest.mjs` (the zoom through
the hand-off), `mobile_journey.mjs` / `webkit_journey.mjs` (a first visit on a phone), `zoom_capture.mjs` (the promo
clip). Their shared Chrome DevTools Protocol client is `brand/tools/cdp.mjs`.

## 5. Adding a layer to the 3D globe

A globe layer is a switch in `LAYERS` (`src/globe/layers.js`) plus a module that draws it and an `apply()` that the
switch calls. `src/globe/volcanoes.js` is the smallest complete example (28 lines); read it first.

1. **The switch.** Add an entry to `LAYERS` in `src/globe/layers.js`:

   ```js
   { id: 'tides', group: 'Earth', name: 'Tide gauges (NOAA, live)', color: '#5fd3ff', on: false },
   ```

   `id` is what share links and the MCP server use (`[a-z0-9_-]`, short, stable: renaming one breaks old links). `group`
   is `Space`, `Air` or `Earth` (the dock's headings come from the order of the list). `on` is the default for a fresh
   visit; use `on: !PHONE` for something heavy. The dock is built from this list, and the visitor's choice is
   remembered per browser (`store` key `ly.<id>`).

2. **The module.** Create `src/globe/tides.js`. Draw with one shared primitive collection (points, billboards or a
   `Primitive`), not one entity per object: thousands of entities are slow. Give each drawn thing `id: obj` so picking
   finds the object, and set `obj.kind`. Load data only the first time the layer is on, and catch failures:

   ```js
   import { C } from './env.js';
   import { scene } from './viewer.js';
   import { L, setCount } from './layers.js';

   const pts = scene.primitives.add(new C.PointPrimitiveCollection());
   export const Tides = {
     list: [], loading: null,
     load() {
       if (!this.loading) this.loading = fetch('https://…').then(r => r.json()).then(d => {
         for (const s of d.stations) {
           const o = { kind: 'tide', name: s.name, lat: s.lat, lon: s.lon, level: s.level };
           o.pt = pts.add({ position: C.Cartesian3.fromDegrees(o.lon, o.lat), pixelSize: 6, color: C.Color.fromCssColorString('#5fd3ff'), show: L.tides.on, id: o });
           this.list.push(o);
         }
         setCount('tides', this.list.length);
       }).catch(e => { this.loading = null; console.warn('tides', e); });
       return this.loading;
     },
     apply() { pts.show = L.tides.on; if (L.tides.on && !this.loading) this.load(); scene.requestRender(); },
   };
   ```

   Use `fetchAsset` (`src/core/assets.js`) for files under `data/`, and `getJSON(url, { relay: true })` from `env.js` for
   a feed without CORS headers (see [section 7](#7-feeds-that-send-no-cors-headers-the-relays)). Feeds that refresh use
   a timer that does nothing while the layer is off.

3. **Wire it.** In `src/globe/main.js`, import the module and call `Tides.apply()` inside `applyAll()` (the function
   behind `hooks.applyVisibility`, which runs whenever a switch changes or a link is applied). If the layer stands on
   the ground, add its id to `GROUND` in the same file so look-up mode hides it. Add it to the `window.OO3D` object for
   the console.

4. **The hover tip and the card.** In `src/globe/ui.js`, `tipFor(o)` returns the one-line hover text and the card is
   built by kind further down. A module can instead give its objects a `cardHtml()` method (and `tip`), which `ui.js`
   uses as is; then **escaping is the module's job**: run every upstream string through `esc()` from `env.js`.

5. **Everything that names layers.**
   - `mcp/place.mjs` `LAYERS` (and the `layers_on` description in `mcp/tools.mjs`): `test/mcp.test.mjs` fails until
     the two lists match.
   - The user guide's layer table (`guide.html`, `#layers`, in the dock's order) and the id list in LINK_FORMAT.md's `l`
     section: `test/docs.test.mjs` fails until every id is in both.
   - `MAP_TO_GLOBE` in `src/core/viewlink.js` if a 2D map layer shows the same thing, so links between the views carry it.
   - [DATA_SOURCES.md](DATA_SOURCES.md): the source, licence, refresh and accuracy.
   - The credits: a `new C.Credit('…')` on the imagery or an attribution on the card, as the source asks.
   - Search (`src/globe/search.js`) if people will look for its objects by name; voice (`src/core/voicecmd.js`) already
     switches any layer by its name ("turn on tides").
   - The Ops detection boxes (`src/globe/ops.js`) and look-up only if it makes sense for this layer.

6. **Phones.** Check memory and frame time with the battery saver on and off, and in the phone profile
   (`brand/tools/mobile_journey.mjs`). Phones cap counts (see how `PHONE` is used in `traffic.js`, `radio.js`, `ops.js`).

7. **Check it** in the browser (no console errors, the dock count appears, a click opens the card, a share link with
   `&a=tides` turns it on) and with a `globe_shot.mjs` render.

## 6. Adding a layer to the 2D map

The 2D map has its own layer contract, enforced by `src/map/engine.js` (summarised from NOTES.md "2D map: adding a layer").
Layers are defined across `src/map/` (`feeds.js`, `aircraft.js`, `satellites.js`, `cities.js`, `hazards.js`,
`osmlayers.js`, `weather.js`, `aviation.js`); a feed both views show belongs in `src/core/` (as quakes, cyclones, cameras, transit and aurora now
are) with the 2D file only placing it on the canvas.

1. `Layers.add({ id, group, name, desc, color, default, points })` before `INIT`. `group` must be one of
   `Layers.groups` (`Air`, `Space`, `Sea & sky`, `Ground`, `Cities`, `Weather & space weather`, `Infrastructure`) or it
   never shows.
   Keep `id` to `[a-z0-9_]`; `points` must equal the Points set id.
2. `Points.define(setId, ly.id, { minZoom })`, then `Points.set(setId, items)` in the fetch. Item colours must be `#hex`.
3. `feed(ly, { interval, fetch: async () => { … }, viewDependent?, minZoom? })`. The fetch must **throw** on failure,
   set `ly.feed.count` itself, and must not set `ly.feed.status` or `nextAt` (the scheduler overwrites them). Use
   `Net.json` / `Net.text` for every request.
4. `Detail.renderers[kind] = obj => html`. **Escape every upstream string with `esc()`**: `Detail.kv` values and the
   `Detail.head` sub-argument go into `innerHTML` raw. Check link schemes with `isHttp()`.
5. A CORS-blocked source: add the host to `NEEDS_RELAY` in `src/map/util.js` **and** `ALLOWED_HOSTS` in `serve.js`
   **and** `serve.py`.

Moving objects (like aircraft and ships) have no generic path: they need a hand-written branch in `Glyphs.draw`. A
top-level exception anywhere aborts `INIT`, so open the map after every change. Modules import only from earlier ones;
names needed before they exist go through the `late` registry in `src/map/util.js`. Add the layer to the guide's 2D map
table too (`test/docs.test.mjs` checks).

## 7. Feeds that send no CORS headers: the relays

A browser can read a feed only if the feed sends `Access-Control-Allow-Origin`. For the few that don't, there are two
relays, and both only carry an allowlist:

- **The local helper** (`serve.js` / `serve.py`, the download version): `/proxy?url=…` for hosts in `ALLOWED_HOSTS`,
  only for the helper's own pages (a Host check, no `Access-Control-Allow-Origin` of its own, every redirect re-checked).
  Keep the two files' lists the same, and equal to the 2D map's `NEEDS_RELAY` (plus old hosts that archived pages use).
- **The public relay** (`relay/worker.js`, a Cloudflare Worker on the owner's account) for the website: the hosts in
  `PUBLIC_RELAY_HOSTS` (`src/core/relay.js`) = the Worker's `TTL` table, each limited to its feed paths (`PATHS`), GET
  only, an Origin header required, a fixed `Accept`, HTML never cached, `Access-Control-Allow-Origin` fixed to the
  published site. It takes one request form only: `relayUrl(url)` builds it (`PUBLIC_RELAY` +
  `encodeURIComponent(new URL(url).href)`, optionally `&t=<digits>` for a camera still's refresh), and any other
  spelling of the same feed gets a 400, so it can't become a second cache entry. Feed URLs carry no query string.
  `test/relay.test.mjs` runs the Worker against a stand-in upstream; `test/relayhosts.test.mjs` checks the host lists
  agree. Last redeployed 2026-10-17 (NDBC and tsunami.gov in, adsb.lol out); it carries no aircraft at all.

In the globe, `relayed(url)` and `getJSON(url, { relay: true })` in `src/globe/env.js` pick the local helper when the
page is served from localhost, else the public relay for the hosts it carries, else nothing (the layer says it needs
the download version). When the deployed Worker refuses a host with its own 403 ("host not on the relay allowlist", a
redeploy not done yet or rolled back), `relayRefused` tells it from a feed's own 403 and `markNotCarried` stops asking
that host for the rest of the visit; a refused path on a carried host gets a different text ("path not on the relay
allowlist").

Adding a host to the public relay needs the feed owner's agreement (the ADS-B networks and OpenSky refuse cloud servers;
don't disguise the relay to get past that) and a redeploy (`npx wrangler deploy` from `relay/`), which is the owner's
call. See NOTES.md "Public relay".

## 8. Adding an MCP tool

The server is `mcp/`: `server.mjs` (the command line: stdio, or `--http`) → `index.mjs` (assembly) → `protocol.mjs`
(JSON-RPC by hand: initialize, tools, resources, prompts, cancellation, argument checks) + `tools.mjs` (the first
tools, and the list of all of them) + one file per newer tool or family (`cams.mjs`, `transit.mjs`, `fires.mjs`,
`country.mjs`, `cables.mjs`, `solar.mjs`, `eclipses.mjs`, `distance.mjs`, `volcanoes.mjs`, `roads.mjs`, `conj.mjs`, `reentry.mjs`,
`sun.mjs`, `meteors.mjs`, `osm.mjs`, `wxdetail.mjs`, `aircraft.mjs`, `space.mjs`) + `place.mjs` (Photon places, framing a view, globe links) + `words.mjs` (shared
wording: `iso`, `km`, `plural`, `areaData`, `limitProp`, `take`…) + `hazards.mjs` (quakes, events, storms through the
core parsers) + `sats.mjs` (element sets and SGP4) + `feeds.mjs` (fetch with a cache, stale-if-error) + `prompts.mjs`
(the ready-made prompts) + `panel.mjs` (the globe in the chat, an MCP App). Transports: `stdio.mjs` (newline-delimited JSON on
stdin/stdout), `http.mjs` (Streamable HTTP on web Request/Response), `http-node.mjs` (serving it from Node), `worker.mjs`
(the Cloudflare Worker: tokens, the Cache API, the free plan's tool list; deployed from `mcp-worker/`). Keep
Node built-ins out of everything but `stdio.mjs`, `http-node.mjs` and `server.mjs`: `test/mcpworker.test.mjs` walks the
Worker's imports. A tool that costs more than a few milliseconds of CPU once its data is cached, or more than ~40 fetches,
goes into `HEAVY` in `worker.mjs`. No SDK; one dependency, satellite.js.

A tool is an object `{ name, title, description, inputSchema, run }`. New tools go in their own file as a factory that
takes `ctx` (see `mcp/volcanoes.mjs`), imported in `tools.mjs` and added to the array `createTools` returns:

```js
// mcp/tides.mjs
import { areaProps, resolveArea, frameArea, globeUrl } from './place.mjs';
import { areaData, limitProp, take } from './words.mjs';

export function tidesTool(ctx) {
  const { feeds } = ctx, link = v => globeUrl(feeds.siteBase, v);
  return {
    name: 'tides',
    title: 'Tide gauges',
    description: 'Water levels now at NOAA tide gauges near a place, with a globe link.',   // for the model: what it answers, from where
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: { ...areaProps('to look'), limit: limitProp(10, 50) },
    },
    async run(a, { signal }) {
      const area = await resolveArea(a, feeds, { need: true, pointKm: 100, signal });
      const d = await feeds.json('https://…', { ttl: 6 * 60e3, timeout: 20e3, signal });
      // … pick, sort, take(list, a.limit || 10)
      const url = link({ camera: frameArea(area), on: ['tides'] });
      return { text: [`3 tide gauges near ${area.label}.`, /* one line each */ `On the globe: ${url}`].join('\n'),
               data: { stations: [], area: areaData(area), url, source: 'NOAA CO-OPS (public domain)' } };
    },
  };
}
```

Then `import { tidesTool } from './tides.mjs'` in `tools.mjs` and add `tidesTool(ctx)` to the array `createTools`
returns.

- **Return** `{ text, data }`: `text` for people and models (short lines, units, times in UTC or the place's zone),
  `data` for programs, always with `url`, a globe link built with `link()` (`globeUrl` in `place.mjs`, see
  [LINK_FORMAT.md](LINK_FORMAT.md)). Name the source and its licence in `data.source`.
- **Arguments** are checked against `inputSchema` before `run` (`checkArgs` in `protocol.mjs`, with gentle coercion of
  numbers and booleans). Use `additionalProperties: false`, ranges and enums. Places: `areaProps()` gives `place`,
  `lat`, `lon` and `radius_km`; `resolveArea()` geocodes with Photon.
- **Errors** a person can act on: `throw new ToolError('what went wrong and what to try', 'invalid_arguments' |
  'unavailable' | …)` (from `feeds.mjs`). Network failures from `feeds.json` already are `ToolError`s.
- **Network**: only through `feeds.json(url, opts)` / `feeds.text(url, opts)` (a `User-Agent` naming the project,
  timeouts, an in-memory cache with `ttl`, the last good answer when a source fails). Data the website copies (TLEs,
  launches, crew, flybys) comes from the site (`feeds.json(feeds.site('data/…'))`): never CelesTrak or Launch Library directly.
- **Shared logic** goes in `src/core/` (and gets its own test there), so the website and the server agree: the tools
  already reuse `core/passes.js`, `core/sky.js`, `core/ais.js`, `core/bikes.js`, `core/launches.js` and more.
- **The bundle**: add the tool's name and a one-line description to `tools` in `mcp/manifest.json` (Claude Desktop's
  extension manifest); `test/mcp.test.mjs` checks the manifest lists exactly the server's tools. Add a row to the tools
  table in `mcp/README.md` and the source to DATA_SOURCES.md ("The MCP server").
- **Pictures**: a tool may return images too (MCP image content), as `traffic_cameras` does with camera stills.
- **Prompts** that should walk a model through several tools go in `mcp/prompts.mjs`.
- **Test** it in `test/mcp.test.mjs`: add the source's answer to `ROUTES` (the pretend Internet; a captured answer in
  `test/fixtures/` for anything big) and a `test('mcp: …')` that calls the tool through the protocol and checks
  `text`, `data` and the link (`decodeView` on its hash). Nothing in the tests touches the network.
- **Version**: a change to the server bumps `VERSION` in `mcp/feeds.mjs`, `version` in `package.json`, in
  `mcp/manifest.json` and both versions in `mcp/server.json` (the MCP Registry entry) together (the tests check they agree).
- **A new `src/core/` import** in `mcp/` goes into `files` in `package.json` too: `test/npmpack.test.mjs` runs
  `npm pack --dry-run --json` and checks the npm tarball is exactly what `mcp/server.mjs` loads.

Only `show_on_globe` opens the globe panel in the chat (`ui: { resourceUri: PANEL_URI }`); other tools return links.

## 9. Data built offline

The browser never queries big catalogues. Scripts in `brand/tools/` download once (cached in the gitignored
`brand/source/`) and write `data/`: `make_small_bodies.py` (1.57M asteroids), `make_stars.py`, `make_galaxies.py`,
`make_exoplanets.py`, `make_moons.py`, `make_spacecraft.py`, `make_eclipses.py`, `make_ephem.py` (the Sun and Moon 2026-2030 for eclipses and occultations), `make_comet_mags.py` (a test fixture), `make_countries.py` (facts and
borders), `make_companies.py`, `make_volcanoes.py`, `make_lighthouses.py`, `make_constellations.py`, `make_airports.py`
(OurAirports' airports, and with `--runways` their runways). See each script's opening
comment for what it fetches and writes. Downloading a new dataset is a decision for the project owner: ask first.

Live feed copies on the website (`data/tle/`, `data/launches.json`, `data/astronauts.json`, `data/flybys.json`,
`data/socrates.json`, `data/news.json`, `data/wind.json`) are made by the site build (below), not committed.

**The city sky pages.** `data/cities.json` (441 cities, 84 of them Indian) comes from one Wikidata query by
`brand/tools/make_cities.py`, and the pages from it are made at every deploy by `brand/tools/make_sky_pages.mjs`. Both
run locally:

```bash
python brand/tools/make_cities.py                 # rebuild data/cities.json; needs zone.tab (pip install tzdata on Windows)
node brand/tools/make_sky_pages.mjs <folder> --date 2026-10-17T06:00Z --tle test/fixtures/stations.tle
```

`make_cities.py` reuses its cached Wikidata answer (`<system temp>/open-overwatch/cities-wikidata.json`, or `--cache
PATH`), so a rebuild from the same answer gives the same file; with no cache it asks Wikidata again (one query, through
curl), which is a new download: ask the owner first. `--top N` keeps the N largest cities of the world (default 400)
besides every Indian one. It prints the time zones it picked by the nearest zone.tab city: check the ones near a
zone border and put corrections in `TZ_FIX`. `make_sky_pages.mjs` writes `<folder>/sky/` (one page per city, a Hindi one
per Indian city, the two lists, `sky.css`), `<folder>/sitemap-sky.xml` and a Sitemap line in `<folder>/robots.txt` when
that file exists: point it at a scratch folder, never the repository root, whose `sky/` and `sitemap-sky.xml` are the
committed stand-ins. `--date` fixes the night (default: now), `--tle` gives it element sets for the ISS line (default
`<folder>/data/tle/stations.txt`; without one, or without satellite.js, the pages leave the pass out), `--site` the
address the canonical links use. A run on 2026-10-17 wrote 527 files, 2.9 MB, in about 4 s.

## 10. Publishing

As it is today:

1. **Branches.** Work happens on the local `rebuild` branch (or a branch merged into it). Nothing is pushed, tagged or
   deployed except when the project owner says so. A local `pre-push` hook refuses every push unless `OO_PUSH_OK=1` is
   set, which is done only on the owner's word.
2. **Versions** are small four-part steps (v0.9.2.8, then v0.9.2.9, …), recorded in the status line of `CLAUDE.md` and
   in `ROADMAP.md`.
3. **`Publish Update.bat`** (Windows) first fetches `origin/main` and fast-forwards the current branch to it; if that is
   not a fast-forward (say a Dependabot PR was merged on GitHub) it stops with nothing changed: merge `origin/main` and
   run it again. It then shows the current version and which branch goes to `main`, asks for the version number and a
   one-line summary, writes the version into `OW_VERSION` in `src/map/version.js`, commits everything, creates an
   annotated tag `v<version>` and pushes the branch to `main` with its tags in one atomic push. If the push fails it
   deletes the tag and takes back the commit (the changes stay staged, and `version.js` already holds the new number,
   so enter the same one again). Before that, give the version's entry in `src/core/whatsnew.js` its date:
   `test/whatsnew.test.mjs` fails while a version with a CHANGELOG.md heading has none.
4. **The Website workflow** (`.github/workflows/pages.yml` → `.github/build_site.py`) runs on every push to `main`, every
   6 hours, and by hand. It builds the site with the current version at the root and the newest 6 annotated `v*` tags
   (`ARCHIVE_KEEP`) frozen under `/v/<tag>/`; an older tag gets a small page there that links to its release zip. Only
   `APP_PATHS` in `build_site.py` are copied into a frozen version, so add every new runtime asset to that list. The dev-only
   folders and files (`SKIP_ROOT`: brand/source/, brand/blend/, .github/, brand/models/previews/, test/, e2e/, notes/,
   relay/, mcp-worker/, brand/clip/, and the dev tools' configs types/, tsconfig.json, tsconfig.workers.json,
   eslint.config.mjs, playwright.config.mjs) are left off the site, except the files
   a page loads (`KEEP_ROOT`). It writes `versions.json` for the landing page's version picker (every tag; `online` is
   how many have a frozen copy, `keep` the budget) and `sitemap-pages.xml` with each page's `lastmod` from git, and refreshes
   the feed copies (TLE groups, launches, crew, flybys, close approaches, headlines, wind). A copy it can't refresh keeps
   the live site's last good one. It also stamps `sw.js`'s `BUILD` with the version and commit, so every published
   version is a new service worker (visitors get a "new version" prompt). After it, `pages.yml` runs
   `make_sky_pages.mjs _site` (above) with satellite.js from `npm ci --omit=dev`; every step of that carries
   `continue-on-error`, so a failure only leaves the city pages out of that deploy. `pages.yml` warns when the site passes 900 MB
   and fails over 950 MB (GitHub Pages allows 1 GB; a frozen version is ~30 MB).
5. **The Release workflow** (`.github/workflows/release.yml`) runs on a `v*` tag: it builds `open-overwatch.zip` (the
   download, with `sw.js` and `offline.html`; keep its file list in step when the app needs new files: `test/release.test.mjs`
   checks it against README.txt, the data files the views fetch and the pages they link to) and `open-overwatch.mcpb` (the MCP server as a
   Claude Desktop extension: `mcp/`, `src/core/`, satellite.js) and attaches both to a GitHub release. The landing
   page's download button points at `releases/latest/download/open-overwatch.zip`.
6. **The relay** (`relay/`) is deployed separately with `npx wrangler deploy` on the owner's Cloudflare account, only
   on the owner's explicit OK, after the change is reviewed and `node --test` passes; the website keeps working without
   the change until then (a host the deployed Worker doesn't carry yet says it needs the download version). The MCP
   Worker (`mcp-worker/`) follows the same rule.
7. **npm**: `.github/workflows/npm.yml` publishes `open-overwatch-mcp` on a `v*` tag (or by hand from the Actions tab)
   with npm trusted publishing and provenance, and skips a version npm already has. It is skipped until the owner links
   the workflow as the package's trusted publisher on npmjs.com and sets the repository variable `NPM_PUBLISH` to
   `true`. The MCP Registry entry is `mcp/server.json` (`mcp-publisher publish` from `mcp/`, the owner's GitHub login).
   A publish by hand from a PC needs `npm publish --provenance=false` (provenance only works in CI). npm ships only the
   `src/core/` modules the server imports (`test/npmpack.test.mjs`); the `.mcpb` still carries all of `src/core/`.
   Links in `mcp/README.md` (the npm page) must be absolute, `../`, `./` or `#anchors`.

After a release: tick `ROADMAP.md` and note anything learned in NOTES.md. `sitemap.xml` is a sitemap index of
`sitemap-pages.xml` (the site's pages: no hand edits to dates, the build takes them from git; a new page only needs its
`<url>` line there) and `sitemap-sky.xml` (the city sky pages, written at each deploy by `make_sky_pages.mjs` over a
stand-in; `sky/` in the repo holds only stand-ins for its two lists, so links to `sky/` resolve in the download and locally).

## 11. House rules

- `src/core/` stays DOM-free and three.js/Cesium-free; run `node --test` after changing it.
- Escape every upstream string before it goes into HTML (`esc()`); check link schemes (`isHttp()`).
- Never point automated runs at CelesTrak. Renders go through `globe_shot.mjs`.
- Respect the sources: polite rates, credit, no disguised clients, and only feeds whose terms allow it.
- Keep edits targeted in big shared files (`main.js`, `ui.js`, the HTML pages): other people may be working there too.
- Phones are first-class: check frame time and memory in the phone profile, not just on a desktop GPU.
- Plain English in the interface and the docs: say what it is, where it comes from and how sure it is.
