# Changelog

What changed in each release, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versions are small four-part steps (v0.9.2.11, then v0.9.2.12, …) rather than strict semantic versioning: every release
is a usable site, and the newest six stay online under `/v/<tag>/` on the website (the landing page's version picker
lists them); older ones are their release zip. The annotated tag messages (`git tag -n99`) are the release notes this
file was built from.

## [Unreleased]

## [0.9.2.20] - 2026-12-22

Every screen and engine checked: about 100 bugs fixed.

### Fixed
- Globe layout: the header fits tablets and small laptops (Layers, Classic map and About ran off the edge); the Weather
  panel no longer opens past the top of a phone held sideways; list rows no longer print over each other; panels, cards
  and strips share one layout that follows the window and the way a tablet is turned; the header's Layers button works.
- Globe picture: city lights no longer shine over land in daylight when 3D terrain is on; no blue flash after loading; the
  aurora no longer paints stray values along the equator.
- Globe controls: the weather time slider moves; shared plane links and "Find flight" work; the time travel slider works from
  the keyboard; search puts the thing meant first ("ISS", "Etna", "Tokyo"); when the USGS feed does not answer, the counts
  say so instead of showing 0.
- Solar System: NOW and the whole time bar fit on phones; headers no longer cover cards on tablets and phones held
  sideways; dragging or pinching on a label moves the view; jumps to eclipses and occultations keep them in sight; flying to
  a bright star shows the star.
- 2D map: the Layers sheet on phones shows its layers and every control; the opening screen can always be left on small
  phones held sideways; the forecast bar, the measure card and the zoom buttons keep clear of each other; the night shade
  crosses the 180th meridian; the "/" and Escape keys do what they say.
- NASA pictures: the true colour and night base maps and the smoke layer use NOAA-20, as the Suomi NPP ones have ended
  (the maps were black, the smoke seven weeks old).
- Satellites with six-digit catalogue numbers, so nearly everything launched since mid-2026, are read by the site build
  (from CelesTrak's CSV).
- Tonight: no more Starlink "trains" that spread out long ago; meteor peak nights are right for every time zone; no "dark
  sky" rating where it never gets dark.
- Country headlines ask for fresh ones when the saved copy is empty or old.
- Every page keeps text and buttons clear of a phone's notch when held sideways.
- Phones: a place, country, aircraft or satellite flown to or followed stays clear of its card; past dates show their year, in amber; the tour is not
  covered by the weather panel; "Share this view" in the Solar System says that it copied the link; the 2D map finds the ISS
  with the satellites off, and its Probe popup closes the sheet it would sit under.
- A before and after comparison leaves the screen with its place, and Escape ends it; no black rims round the city lights.
- The landing page no longer starts its 3D models in a browser without WebGL.

### Changed
- Fresh tracks from JPL Horizons for Chandrayaan-2 (to 2027-01-15), Aditya-L1 (to 2027-03-22) and Hayabusa2 (to 2027-03-01).

### Added
- Browser tests of the layout at six screen sizes, the lighter pages also in Firefox and Safari's engine, and
  brand/tools/screen_sweep.mjs, which measures every page at 25 sizes.

## [0.9.2.19] - 2026-12-02

A second debugging run: 40 more bugs fixed.

### Fixed
- Globe: picking an eclipse opens its shadow again (it did nothing); watching a near miss 6 to 7 days ahead keeps both
  satellites; the near-miss card's buttons no longer lose clicks; the zoom buttons and keys step sensibly while following
  something; Near misses, Flybys and Falling soon clear the old orbit line and country outline; "passed" flybys; layers
  a near miss turns on show in the dock.
- Solar System: dwarf planets and named asteroids are lit, not black; flying to a dwarf planet stops at the right
  distance; eclipse and occultation bodies keep step with the Moon; comets stay when "Other" asteroids are off; no
  passing through the Earth after a jump to an eclipse; the light-delay ghost, refocusing, live links pasted into an open
  page, the picked asteroid's orbit line and the radio bubble card.
- 2D map: live cards keep keyboard focus; single-key shortcuts are off under dialogs; Pause stops live transit and ship
  polling; radio lists only stations the page can play, with escaped fields; satellite Center, "1 h 60 min", late road
  distances, repeated shared drawings, glyph canvas on fractional-DPR screens and hover names for seven layers.
- Site: the service worker's cache-first files are served from the cache while online and reach the page before the
  cache write; the ISS line no longer shows NaN when its API fails; Pluto spins the right way; MGRS at 84°N.
- MCP: cancelling one call no longer fails others sharing the same load; the free plan's prompts name only its tools;
  the ship search says when it looked only at the nearest ships; re-entry windows are "usually ±25%"; old years in
  times; relay `t=` keys.

### Changed
- Each page's CSP allows jsDelivr by package path instead of the whole host, and the SRI check refuses a bare host.
- Three more accessibility checks (Hindi text without `lang="hi"`, ticking text in live regions, faint buttons); the
  globe's weather model chips are now readable.
- Kepler-90's planets read Kepler-90 b to i, Proxima's Proxima Centauri b and d; the globe's launch list counts down to
  the hour, minute or second as Earth now does; the 2D map keeps finished storm tracks as the globe does; credits link
  OpenStreetMap and OpenTopoMap and cite OpenSky's paper.
- Hera, Chandrayaan-2 and Aditya-L1 tracks re-fetched from JPL Horizons (now to 2027-01-10, 2026-12-28, 2027-02-18).

## [0.9.2.18] - 2026-11-06

A full debugging run: 57 bugs fixed.

### Fixed
- Globe: picks go in order of closeness, so a nearby dot no longer beats the cone, perimeter or model under the pointer;
  a NaN camera (Cesium's zoom on the exact centre pixel) is guarded and put back instead of killing the render loop; the
  pick shaders are linked before the first hover, and software WebGL no longer freezes on hover; touch taps on satellite
  models, re-entry corridor cards, models and aircraft away from the live moment, layers switched off during their load,
  airport tips, military pins on terrain.
- Solar System: shared links to stars, exoplanets and galaxy clusters land on the right body or say they could not; the
  eclipse search runs in a worker; asteroid search works on phones; clock rates, dates and names in links; card timelines
  after a jump in time; an ended spacecraft track says so.
- 2D map: Plate readers and Military areas at half zoom levels; NYC camera pictures on the published site; glyphs under
  polygons can be selected; Measure closes areas on the first corner; forecast and ground-track races; page-load layout
  shift from the splash font and skip link.
- Site: the phone menu and Hindi toggle on the landing and India pages; Launch buttons use the live pages; Ironbound and
  credits links; the offline page from subfolders; archives carry the light pollution and borders files.
- MCP: a cancelled call can no longer kill the server; old data says how old it is; official country names, far-future
  comets, eclipse counts and several wording errors. `weather` data now says `high_c` and `low_c`.

### Changed
- The Performance run prints page errors and fails when a page's renderer dies.

## [0.9.2.17] - 2026-11-01

Smoother everywhere, and a night side you can see.

### Changed
- The globe's night side is shaded, never hidden: from space the land, coasts and oceans stay visible under the city
  lights (a night-only copy of Blue Marble makes up for the lit-globe shader's fixed 30%), close in it is fully lit.
- Smoothness, from a new performance run on GitHub Actions (`.github/workflows/perf.yml`, every page on desktop and a
  4x-slowed phone; baseline and findings in `docs/PERFORMANCE.md` and `docs/perf-findings.md`):
  - globe: dots and icons picked on the CPU instead of a full GPU redraw (a 27 s hover freeze under software WebGL),
    render recovery after a bad frame, shaders warmed before they are needed, the aurora grid read in a worker, paced
    model refreshes, no boot hitches from the default layers;
  - Solar System and Tonight: smoother flights, asteroid uploads in stages, labels without per-frame writes, the
    farthest-object search in a worker, skeletons while cards load;
  - 2D map: bounded glyph frames, hover without layout thrash, refreshes that only touch what changed, feeds that rest
    in a hidden tab;
  - landing, guide and India pages: one design system (shared tokens, nav, buttons and type) with no layout shift, the
    3D fleet viewer loaded only when asked, and contents links that land on their sections again.

### Fixed
- India's language button; the Solar header's clock no longer rewrites itself five times a second; Chandrayaan-2's
  track runs to 2026-11-26 (JPL Horizons revised it).

## [0.9.2.16] - 2026-10-17

What's in the sky tonight in your city, a page for teachers, and the second audit.

### Added
- "What's in the sky tonight in <city>" for 441 cities (`/sky/`), in Hindi for India's 84 (`/sky/hi/`): sunset, the
  Moon, the planets after dark, the next visible ISS pass, the Bortle class and three binocular targets, worked out at
  every 6-hourly site build, then the live Tonight card. Cities from Wikidata (CC0, `brand/tools/make_cities.py`);
  `sitemap.xml` is now an index naming `sitemap-sky.xml`; the pages are build output, never in the zip or `/v/`.
- For teachers (`/teach/`): twelve classroom activities for ages 7-11, 11-14 and 14-18, with links that open the globe,
  the Solar System view or Tonight at the right moment, questions and what to check, print styles and a citation.
- Solar System: Apophis on its JPL Horizons track for 2026-2035, through its 13 April 2029 pass 38,011 km from Earth's
  centre and on the orbit it leaves on; BepiColombo in orbit around Mercury from its capture on 12 November 2026; both
  habitable zones round other stars (Kopparapu 2014, conservative and optimistic).
- A clean-machine install test on Linux, Windows and macOS (`.github/workflows/install-test.yml`: the release zip with
  `node serve.js` and no npm install, and the npm package's MCP server); a 1280x640 GitHub social preview; the README's
  one-line installs, a comparison with six similar projects and "Why not just use X?".
- For developers (dev dependencies only, still no build step): `npm run typecheck` (TypeScript 6.0 over the JSDoc) and
  `npm run lint` (ESLint 10, bug rules only) in CI; fuzz tests of every decoder of untrusted bytes
  (`test/fuzz.test.mjs`); the MCP server ready for npm and the MCP Registry, nothing published (`.github/workflows/npm.yml`, `NPM_PUBLISH`).

### Changed
- MCP answers across the dateline: a round-the-world country is its outline plus the sea within 2.5° that no other
  country is nearer, so Fiji's quakes include those east of 180, the United States' the Aleutians and the sea off
  Hawaii, and Russia claims neither them nor Hokkaido's coast; storms count up to 8° out to sea, never over another
  country's land; `sun_and_moon` uses the place's own calendar day (right at UTC+12 to +14).
- MCP answers say what they know: the website has no live aircraft, so its links leave them out and point to the
  download; an empty 200 answer keeps the last good one (a 204 means "nothing", as for a field with no METAR); aurora's Kp skips readings older than 72 h; a time with no zone is
  UTC or the place's clock, never the host's; `show_on_globe` also takes Solar System, Tonight and `/v/` links.
- Your location comes only from your device: the 2D map's IP lookup (ipapi.co) is gone. If the device says no, tap the
  map or search "lat, lon"; the place is kept rounded to 0.01° for 24 hours. Worldwide ships (aisstream.io) come only
  with the download, through its helper; Esri's maps are streamed, never cached (offline: NASA's Blue Marble).
- Credits and licences follow the sources' terms ("Powered by Esri", OpenStreetMap's copyright link, OpenSky's paper,
  every non-commercial source listed), privacy notices say what each service is sent, and LICENSE is the plain MIT text.
- Launches with a vague date ("NET October", a quarter, a week, a fiscal year) stay listed until that period ends and
  read "Q4 2026" or "FY 2027"; one with no precision given shows its full time.
- Weather stops at the model run's last hour (later frames repeated it under new labels), and compare mode at the
  shorter run; times are on your clock with its zone; voice answers name their source.

### Fixed
- Accessibility: a closed globe card stops what it started and gives focus back; Look up, the home page's feed, the
  India page's live strip and the Tonight card are no longer re-read as they update; Tonight keeps focus and has real
  headings; the 2D map's splash and welcome card hold focus; the Solar System works from the keyboard; the demo clips
  play once with a pause button; Hindi words are marked `lang="hi"`, and `/india/hi/` is labelled in Hindi without JS.
- Phones: the 2D map's sheets survive rotation and the keyboard, centring aims above an open sheet, its card and probe
  buttons, zoom control and forecast buttons are 44 px and its pills 40 px; Solar System lists and cards no longer cover each other, and its credits open as a sheet.
- The dateline: a storm at 179.5°E and 179.5°W is one storm, drawn once on the 2D map; fire tiles load on both sides
  of 180; satellites numbered under 10000 are found by links and lookups.
- Volcano heights are in metres (Mount Blackburn 4,996 m, not 16,390). "///15KT" reads "direction not reported" and
  the runway in use falls back to the model wind; the 2D map lists NWS alerts that have only forecast zones.
- Claims that overstated: 18,000+ satellites (every active one plus three debris clouds), 24 orders of magnitude, a
  download of about 85 MB, a forecast of 5 days (3 on phones); the accuracy table includes Uranus (1.5″).

### Security
- Decoders of untrusted bytes, hardened by the fuzz tests: no hang on GRIB2, CCSDS, JPEG 2000, vector-tile or GTFS-RT
  data that is cut off or lies about its length; no size believed past the data (capped at 2^24 points); no NaN where a
  number is promised; METAR and TAF winds past 360° and impossible days are left unread.
- The local helpers answer a NUL byte in a path or a malformed request with a 400 (a `%00` path could stop them); the
  aisstream tunnel serves only their own pages, at most 4 at once, and never reads or logs the key.
- The public relay takes `t=` only on camera stills within 10 minutes of now, and gets a rate limit of 60 requests a
  minute per address on the way upstream. Not deployed yet.

## [0.9.2.15] - 2026-10-17

Tonight for any place, and honest about what is live.

### Added
- Tonight for any place: type one in, or open `tonight.html#at=lat,lon&name=…` (a place from a link is shown, never
  saved); an embeddable card (`tonight.html#embed=1&sections=passes,planets,…`); the MCP `night_sky` answer links to it.
- ISRO's missions in the Solar System view from JPL Horizons tracks (Chandrayaan-1, Chandrayaan-2, Chandrayaan-3's
  propulsion module and Vikram, Aditya-L1, Mangalyaan), linked from the India page and placed by MCP `where_in_space`.
- EMSC as a second earthquake catalogue beside USGS (globe, 2D map, MCP `earthquakes`): a quake EMSC solved too reads
  "confirmed" instead of "reported".
- A real Hindi page at `/india/hi/` (made from the English one by `brand/tools/india_hi.mjs`) and the main voice
  commands in Hindi. A "What's new" card once after an update; a maskable icon and screenshots for the install sheet.
- The download zip carries the airport, runway, deep-sky and light-pollution data, the home, about, guide and India
  pages, LICENSE and NOTICE. Browser tests for the zoom into the Solar System and back and the panels that links open.

### Changed
- Honest about what the website carries: the relay (redeployed 2026-10-17) now carries NOAA buoys and DART but no
  aircraft network, so both views say once that live aircraft come with the free download and stop asking, instead of
  "0 AIR" and endless retries. The home page and the README lead with the zoom, satellites, storms, quakes and
  Tonight, and the install sheet no longer promises aircraft. The home page loads its 3D models only when its fleet
  section nears the screen, and the phone clips on the home and India pages wait for a tap.
- A faster globe: Low renders at 0.75 resolution (0.66 on phones) without FXAA, the limb halo or the cloud relief,
  Balanced at 0.9; Starlink is off by default on phones; hover tips pick only at rest; desktops load the 4k cloud
  texture, not the 8k, unless the GPU and screen can show it.
- Solar System orbit lines pass through their bodies close up (Pluto sat 56,000 km off its line); on desktops the
  standalone view's 19 MB faint-asteroid file waits until the camera passes 1.5 AU from the Sun or a search needs it.
- After a publish an open app keeps one version's pages and code together, and other tabs are asked to reload. The
  website keeps the newest six releases under `/v/<tag>/` and no longer publishes e2e/, notes/, relay/, mcp-worker/,
  brand/clip/ or test/ (except the one JPL fixture the Solar System's accuracy table loads).

### Fixed
- Sunrise, sunset, solar noon and the night side ran about 1.6 minutes early; moonrise and moonset include the Moon's
  parallax everywhere; eclipse sub-points were up to ~10 km off; Saturn near quadrature was up to ~0.27 mag too bright.
- A NOAA storm point without a position no longer puts a storm at NaN or empties the storms layer, and a GDACS
  cyclone without coordinates no longer puts a storm at 0,0.
- The globe's boot screen says what failed, with Retry and the 2D map; phone panels no longer cover each other. The
  Solar System's hand-over roll no longer bounces back to the globe, and its flights jump with reduced motion.
- Sky alerts fire once, after the service worker is ready, and up to 2 hours late after a tab slept.
- Passes of decaying satellites no longer throw, 15 near-parabolic comets no longer decode as parabolas, the 2D map's
  phone buttons are 44 px, and `plate_readers` no longer calls a place outside North America an outage.

### Security
- The satellite workers load a self-hosted satellite.js instead of an unchecked CDN file; the relay takes one canonical
  request form per feed (anything else is a 400), so re-spelled requests can't bypass its cache; every workflow action
  is pinned to a commit SHA; a malformed MCP `/mcp/` path is a 404, not a crash (the hosted Worker still runs the
  earlier version until it is redeployed).

## [0.9.2.14] - 2026-10-15

India.

### Added
- An India page at `/india/`, in English and हिन्दी: launches from Sriharikota, India's satellites, the next ISS passes
  over six Indian cities in IST, dark skies from Hanle to India Gate, the monsoon and cyclones over the Bay of Bengal
  and the Arabian Sea, Himalayan quakes, modelled air quality over north India and the 2D map over South Asia, each
  opening the globe already set there; with its own clips and share image. No tracking: campaign tags are removed
  from the address and share links, never read.
- The website's aircraft code can read adsb.lol through the relay on a shared grid (the relay side is not live: adsb.lol
  refuses Cloudflare for now, so the published globe still has no live planes; the download version is unchanged).
- Tools for vertical promo videos (`brand/tools/tiktok_tour.mjs`, `brand/tools/promo_hyper.py`).

## [0.9.2.13] - 2026-10-14

Checked, and darker skies.

### Added
- Provenance on every live layer: each card says which sources reported it, how many agree, how old the data itself is
  (not the download) and a confidence (confirmed, reported, stale, unknown) by a rule written in the guide; the MCP
  answers carry the same line. Export what's on a layer as GeoJSON, CSV or KML.
- The Sun now: solar wind speed and density, Bz, the flare class now and the day's peak, and NOAA's alerts in plain
  words, beside the aurora on the globe and in Tonight (MCP `space_weather`).
- Your sky: the Bortle class and sky brightness where you are (2016 World Atlas of artificial sky brightness, CC BY-NC),
  the nearest darker sky, and a light-pollution layer on the globe and the 2D map.
- Deep sky tonight: Messier, NGC and IC objects well placed tonight for eyes, binoculars or a small telescope
  (OpenNGC, CC-BY-SA-4.0) (MCP `dark_sky`).
- Falling soon: satellites and debris predicted to re-enter in the next 30 days, worked out from the element sets (decay
  from n-dot and drag through a solar-scaled atmosphere), each with a window of ±25% of the time left and its corridor;
  on the globe (list, cards, a corridor layer), the 2D map and the MCP server (`reentries`).
- MCP server 0.4.0: 38 tools.

### Security
- Integrity hashes on every library from a CDN, a Content-Security-Policy on every page (no inline script allowed on
  the 2D map either), and the fonts served from the site instead of Google Fonts.
- Dependabot, CodeQL, `npm audit`, a licence check of the shipped dependencies and a coverage floor in CI; CODEOWNERS,
  topics and a protected main branch.

## [0.9.2.12] - 2026-10-14

Back in time.

### Added
- Time travel with real history: rewinding the globe shows the earthquakes from the USGS catalogue, the storms and
  natural events of that time, and the satellites where they were, from an archive of past orbits.
- The oceans and the air: NOAA buoys, tsunami buoys, tide gauges, sea-surface temperature, modelled air quality, smoke
  and dust.
- A contributor on-ramp: CONTRIBUTING.md (run it, test it, the house rules, how a change gets released, good first
  issues), issue templates for bugs, features and data sources, a pull request template, SECURITY.md with a private
  reporting route, a Code of Conduct (Contributor Covenant 2.1), GOVERNANCE.md (what owning the project involves, how
  releases, the relay and the MCP Worker are run), this changelog, and a dev container for one-click setup.
- The Zenodo DOI in the README and CITATION.cff.

### Fixed
- Browser tests on GitHub's runners: one worker and longer limits on the 2-core machine, one globe per test at a time,
  the 2D map waits for its splash, the first-visit chooser is clicked until it closes, failure reports actually upload,
  and a Linux reference picture for Tonight on a phone.

## [0.9.2.11] - 2026-10-13

A quiet maintenance release.

### Added
- Copyright headers in every source file and a NOTICE file (the credit to keep in copies and forks).
- Copyright metadata in the images and 3D models (PNG text, JPEG comment, glTF `asset.copyright`).
- The first Zenodo archive of the repository.

### Fixed
- A CI test fix; the citation file's version and date.

## [0.9.2.10] - 2026-10-13

Growth round 2: Earth now.

### Added
- **Earth now** on the 3D globe (band button, `E`, `#go=now`): quakes, tropical cyclones, the aurora, launches in the
  next 24 hours, people in space, asteroid flybys, wildfires and the weather's extremes, with short history charts;
  every line flies there.
- Airports: their METAR and TAF in plain words with flight-category colours, arrival and departure estimates with honest
  ranges that keep score, and which runways are in use.
- Solar System: solar and lunar eclipses and lunar occultations 2026-2030 (checked against NASA's canon and published
  predictions), which comets are bright now and when each peaks, Juno around Jupiter through its perijoves.
- The 2D map catches up again: the forecast weather models (wind, temperature, pressure with isobars, gusts, cloud,
  rain, waves; GFS or ECMWF, side by side), aircraft cards with type, owner and route, airport boards, military areas
  and plate readers.
- MCP server 0.3.0: 32 tools (`weather_details`, `aircraft_lookup`, `where_in_space`, `airport_weather` among the new
  ones), and a version for Cloudflare Workers (`mcp-worker/`) so claude.ai and ChatGPT connectors can use it (not
  deployed yet).
- Browser tests: every page in headless Chromium on every push (Playwright, `npm run e2e`), with the feeds stubbed and
  five picture checks.

### Changed
- The weather drawing, model loading, adsbdb client and aircraft card words moved into `src/core/`, shared by the globe
  and the 2D map; the 2D map's own sun model, geodesy and escaper are gone.

### Fixed
- The 2D map's "3D globe" button lost the view on a middle-click.

## [0.9.2.9] - 2026-10-13

The growth push.

### Added
- Weather 2.0: ECMWF beside GFS with a side-by-side slider, sea-level pressure with isobars and highs and lows, gusts,
  and ocean waves.
- Solar System: 22 missions with their real paths and mission cards, comets with proper tails, and a "Where is it now?"
  search with shareable links.
- Aviation: aircraft cards with type, registration and operator, the weather outside in the cockpit, airports with
  arrival and departure boards, runways and crosswinds.
- The site installs as an app and works offline; touch hints and an accessibility pass on every page.
- The Claude extension grows to 29 tools (cameras with pictures, transit, wildfires, country briefings, cables, the
  planets, eclipses, meteor showers and more).
- A user guide (`guide.html`) that explains all of it.

### Changed
- Military areas, licence-plate readers and 3D buildings come from map tiles instead of the overloaded Overpass API.
- The 2D map catches up with the globe (ships, bike share, transit, hurricane cones, fires, draw and measure) on one
  shared, tested feed core in `src/core/`.

## [0.9.2.8] - 2026-10-11

Ask Claude about the Earth.

### Added
- An MCP server (`mcp/`, free, no keys) with fourteen tools over the site's open data: earthquakes, the ISS and when to
  see it, launches, people in space, asteroid flybys, hurricanes, wildfires and eruptions, Baltic ships, bike share, the
  weather, the aurora and tonight's sky. Every answer links into the globe; in Claude Desktop the live globe appears in
  the chat. Claude Desktop installs it from `open-overwatch.mcpb`, attached to the release.
- Share links carry a drawing (pins, lines, areas, distances, country outlines), switch layers on or off and follow a
  satellite; a link pasted into an open globe takes it there.

### Changed
- On phones the measure card shrinks to a strip while you place points; launch pads at one site share a label.

### Fixed
- From a code review: safer camera cards, the cockpit riding the follow camera, pinch zoom in the cockpit, and many
  small guards, with regression tests.

## [0.9.2.7] - 2026-10-11

The globe goes live.

### Added
- Live traffic cameras from twelve regions projected into the 3D city; live buses, trams and trains in Boston,
  Helsinki, Norway, Austin and Minneapolis; simulated cars on real roads (measured speeds in New York and Finland);
  Baltic ships with wakes; bike share worldwide; keyless 3D terrain.
- One weather timeline from two hours back to five days ahead (NOAA GFS, read in the browser), hurricane cones for every
  ocean, wildfires from space, lightning, before/after satellite pictures.
- Tactical looks (night vision, thermal), a HUD and a cockpit; voice with no key; place search, directions you can fly,
  launch replays, a director for clips, draw and measure, world radio, photoreal 3D cities with your own Cesium ion
  token, and a battery saver.

## [0.9.2.6] - 2026-10-09

A landing page with a heartbeat.

### Changed
- The landing page is rewritten around what the map actually showed on 1 October 2026, why the project exists (no
  account, no cookies, no analytics, open data only), what you get and what you don't, and every version still online.

### Fixed
- The page no longer claims the app is a single HTML file; the download size says about 70 MB.

## [0.9.2.5] - 2026-10-06

### Added
- "Tonight above you" (a Tonight button on the globe and `tonight.html`): visible passes, bright planets, meteor
  showers, the Moon, dark times, the cloud forecast, aurora chance, launches near you, the next eclipse, who is in space,
  and reminders.
- Look up: constellation figures, tap to identify, "Find" guidance, the sky on any date 1800-2049, red-light mode,
  pinch to zoom.
- Rocket launches with countdowns, people in space, search everything, find a flight by ticket number, share a picture
  of the view, embed the globe, install as an app, a warning before the weather-balloon layer, footer notices and a
  licence table.

### Fixed
- 80 defects from two review rounds, including a script-injection hole on the 2D map, cards overwriting each other,
  look-up leaks, "AA1234" read as a hex address and meteor peak nights a day off. The site build now keeps the last
  good copy of any feed it cannot refresh.

## [0.9.2.4] - 2026-10-04

### Added
- An About page for the creator, with Ironbound linked from the landing page, the About page and the footers.
- Search tags on every page (descriptions, canonical URLs, social cards, structured data), `robots.txt` and
  `sitemap.xml`.
- An MIT licence for the code and a `CITATION.cff`.

## [0.9.2.3] - 2026-10-04

### Added
- Click any country: facts, what is happening there, its biggest employers and its headlines.
- Layers: big employers as towers, volcanoes, the live aurora oval, the Sun overhead and time zones, asteroid and comet
  flybys with a scale view.
- A guided 80-second tour, links that share a view, and 3D buildings from OpenStreetMap close to the ground.

### Fixed
- Taps on land are no longer stolen by satellites on phones (tested by touch on an Android emulator).

## [0.9.2.2] - 2026-10-03

### Added
- Weather mode: live infrared clouds (GOES and Himawari), rain radar, satellite rain, moving wind and a temperature wash,
  animated over the last hours.
- Lighthouses of the world: 14,901 with height, light and range.
- Phones: a bottom dock (Explore, Layers, Time, Look up, North). Desktop: zoom, north-up, top-down and reset buttons
  with a compass, and `+ - N T R` keys.

### Changed
- Dragging the globe on phones is about 3x smoother, and the zoom out to the Solar System no longer freezes.

## [0.9.2.1] - 2026-10-03

### Added
- Other solar systems: 6,339 NASA exoplanets at their real stars; fly into any of them (TRAPPIST-1 in full).
- Look up: hold the phone to the sky to see the satellites and planets above you, with the next ISS pass.
- Eclipses 2027-2030: the Moon's shadow crossing the globe, matched to NASA's predictions.
- Light delay and our radio bubble in the Solar System; "Under the hood" panels with live accuracy against NASA JPL.

### Changed
- Phones: a smoother zoom from Earth to the Solar System and no grain layer on the 2D map; tested in Android Chrome and
  Safari's engine.

## [0.9.1] - 2026-10-02

The rebuild: one coherent project instead of three big HTML files.

### Added
- One seamless zoom: the globe hands its camera to the Solar System view past the Moon and takes it back near Earth,
  on one clock.
- 20 major moons from Mars to Pluto (orbits fitted to JPL Horizons) with real surface maps for 15 of them.
- The cosmic web finale: 43,480 galaxies from the 2MASS Redshift Survey.
- Near misses: CelesTrak SOCRATES close approaches you can watch happen; all active satellites and three debris clouds.
- Graphics levels with automatic step-down, shader pre-warm, a software-GPU hint.

### Changed
- The code moved onto ES modules: `src/core/` (shared, DOM-free, tested against JPL Horizons), `src/globe/`,
  `src/solar/` and `src/map/`. CI, `docs/ARCHITECTURE.md` and `docs/DATA_SOURCES.md` arrived.
- Phones: half the load time on a first visit, touch that works, layouts that fit.

### Fixed
- The scroll-zoom lag reported on a Mac in Firefox; no "Failed to fetch" pop-up on a first visit.

Older versions (v0.5 to v0.9) came before the rebuild; their tags are still in the repository and on the website.

[Unreleased]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.11...HEAD
[0.9.2.11]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.10...v0.9.2.11
[0.9.2.10]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.9...v0.9.2.10
[0.9.2.9]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.8...v0.9.2.9
[0.9.2.8]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.7...v0.9.2.8
[0.9.2.7]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.6...v0.9.2.7
[0.9.2.6]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.5...v0.9.2.6
[0.9.2.5]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.4...v0.9.2.5
[0.9.2.4]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.3...v0.9.2.4
[0.9.2.3]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.2...v0.9.2.3
[0.9.2.2]: https://github.com/destinjones/open-overwatch/compare/v0.9.2.1...v0.9.2.2
[0.9.2.1]: https://github.com/destinjones/open-overwatch/compare/v0.9.1...v0.9.2.1
[0.9.1]: https://github.com/destinjones/open-overwatch/compare/v0.9...v0.9.1
