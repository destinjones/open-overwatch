# Open Overwatch

Live open-data situation views on a static site: a 2D map (Leaflet), a 3D Earth (CesiumJS) and a Solar System to
Local Group view (three.js). No build step; ES modules from `src/`, libraries via CDN import maps.

**Status: v0.9.2.19 published 2026-12-02 (a second debugging run on Fable fixed 40 more bugs: the globe's eclipse view, lit dwarf planets, 2D map focus and shortcuts, the service worker's cache; per-package jsDelivr CSP, three new a11y checks, Hera/Chandrayaan-2/Aditya-L1 re-fetched (Chandrayaan-2 ends 2026-12-28); MCP Worker and relay fixes not yet redeployed, the owner said not now); v0.9.2.18 published 2026-11-06 (a read-only debugging run confirmed 57 bugs, all fixed: closeness-ordered globe picking, the NaN camera guard, shared Solar links, the phone menu, half-zoom map layers, the MCP cancel crash); v0.9.2.17 published 2026-11-01 (smoothness: a GitHub performance run on every page with fixes from its findings, CPU picking on the globe, workers for aurora and the farthest-object search, a shared design system for the content pages, the globe's night side shaded instead of hidden); v0.9.2.16 published 2026-10-17 (a second audit with 118 verified findings fixed, city sky pages /sky/ (441 cities, Hindi for India) built at deploy, /teach/, type check + ESLint + decoder fuzzing in CI, a clean-machine install test, npm/MCP Registry ready but unpublished, no IP location, aisstream download-only, Esri not cached; MCP 0.4.2); v0.9.2.15 published 2026-10-17 (a 14-lens audit with 108 verified findings fixed in 24 packages: honest about what the website carries, sky times to the minute, a faster globe and phone tiers, Tonight for any place, What's new, EMSC confirmations, ISRO missions, the relay with NOAA buoys/DART/tsunami.gov and no adsb.lol, trimmed Pages archives, a fuller zip, weather opens without waiting for the model; MCP 0.4.1); v0.9.2.14 published 2026-10-15 (the India page /india/ in English and Hindi for Meta ads, promo video tools; the adsb.lol relay code is in but the relay was rolled back because adsb.lol refuses Cloudflare); v0.9.2.13 published 2026-10-14 (provenance on every live layer, the Sun panel, Your sky and Deep sky tonight, re-entries, SRI/CSP/self-hosted fonts, Dependabot/CodeQL/audit/licence/coverage in CI, MCP 0.4.0 with 38 tools); v0.9.2.12 also 2026-10-14 (time travel with real history, ocean and air layers, the contributor on-ramp, browser tests green on GitHub); v0.9.2.11 published 2026-10-13 (a quiet maintenance release: copyright notices, the CI test fix, the first Zenodo archive); v0.9.2.10 published 2026-10-13 at the user's request (growth round 2: Earth-now dashboard, airport weather and arrival estimates, eclipses/occultations and comet brightness in the Solar view, the 2D map with forecast weather, aviation and OSM layers, MCP 0.3.0 on a Cloudflare Worker, browser tests in CI; v0.9.2.9 the growth push: 2D map catches up on a shared feed core, weather 2.0, solar missions and comets, aviation, OSM layers from tiles, an installable offline app, MCP 0.2.0, a user guide; v0.9.2.8 ask Claude, 2026-10-11; v0.9.2.7 the globe goes live, also 2026-10-11; v0.9.2.6 on 2026-10-09, v0.9.2.5 on 2026-10-06, v0.9.2.4 and v0.9.2.3 on 2026-10-04, v0.9.2.2 and v0.9.2.1 on 2026-10-03, v0.9.1 the rebuild on 2026-10-02). Publish only when the user asks: never push,
tag, run `Publish Update.bat` or deploy on your own; work on the local `rebuild` branch (a local pre-push hook blocks pushes
unless OO_PUSH_OK=1, set only when the user says push). Versions stay tiny: next is v0.9.2.20, then v0.9.2.21.**

Read first: `ROADMAP.md` (what's next, tick boxes as you go) · `docs/ARCHITECTURE.md` (structure, units, frames) ·
`docs/NOTES.md` (per-view lessons, publishing pipeline, 2D map layer contract, feed status, Blender) — read only the
section you need.

## Rules
- `src/core/` is DOM-free and three.js-free so Node can test it; vectors are written into `out` objects (x, y, z).
- Space frame everywhere: heliocentric ecliptic J2000, AU, Julian Dates. Run `node --test` after core changes.
- 2D map: escape every upstream string with `esc()`; relayed hosts must be in NEEDS_RELAY + serve.js + serve.py.
- Never point automated runs at CelesTrak (it firewalled this PC once); renders go through `brand/tools/globe_shot.mjs`
  (headless Edge on the GPU; `OO_URL=…` for other pages). Downloads of new datasets need the user's OK.
- Keep edits targeted in big shared files; another session may also work in this folder.

## Running
Preview config `open-overwatch` (.claude/launch.json) serves the folder on http://localhost:8787 (serve.js).
Pages: /open-overwatch.html ("Enter silent" skips audio), /globe.html, /solar.html. Console handles: `window.OW`,
`window.OO3D`, `window.OOSS`. MCP server: `node mcp/server.mjs` (stdio; `npm install` once for satellite.js; `--site
http://localhost:8787/` links to the local copy); see mcp/README.md.
