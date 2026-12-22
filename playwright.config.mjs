// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// End-to-end browser tests (e2e/*.spec.mjs): every page in headless Chromium against the local helper (serve.js), with
// the live feeds stubbed (e2e/support/net.mjs). `npm run e2e`; docs/TESTING.md has the rest. Not part of `node --test`.
// OO_E2E_ENGINES=1 runs only the layout checks of the pages without WebGL (layout.spec.mjs, @light) in Firefox and WebKit.
import { chromium, defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

const PORT = +(process.env.OO_E2E_PORT || 8805);
const CI = !!process.env.CI;
// Playwright's own Chromium (CI: `npx playwright install --only-shell chromium`); on Windows without it, the installed
// Edge, so a checkout runs the suite with no browser download. OO_E2E_CHANNEL=chrome|msedge|chromium picks one.
const ownChromium = () => { try { return existsSync(chromium.executablePath()); } catch (e) { return false; } };
const channel = process.env.OO_E2E_CHANNEL || (process.platform === 'win32' && !ownChromium() ? 'msedge' : undefined);
// Software WebGL (SwiftShader) by default: it draws the same picture run after run and needs no GPU (GitHub's runners
// have none), so the picture checks can be tight. OO_E2E_GPU=1 uses the GPU instead (faster globe, no picture checks).
const gl = process.env.OO_E2E_GPU ? ['--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const chromiumOnly = { channel, launchOptions: { args: [...gl, '--disable-features=PaintHolding'] } };   // WebKit refuses to start with these
const light = { testMatch: /layout\.spec\.mjs$/, grep: /@light/ };

export default defineConfig({
  testDir: 'e2e',
  testMatch: /.*\.spec\.mjs$/,
  outputDir: 'e2e/.results',
  timeout: CI ? 300_000 : 120_000,   // GitHub's runners: 2 cores and software WebGL, a globe takes minutes to settle
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.OO_E2E_WORKERS ? +process.env.OO_E2E_WORKERS : CI ? 1 : 2,   // three software-WebGL browsers at once starve each other
  retries: CI ? 1 : 0,
  forbidOnly: CI,
  reporter: CI ? [['list'], ['html', { open: 'never', outputFolder: 'e2e/.report' }], ['github']] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'dark',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: process.env.OO_E2E_ENGINES ? [
    { name: 'firefox', use: { browserName: 'firefox' }, ...light },
    { name: 'webkit', use: { browserName: 'webkit' }, ...light },   // Safari's engine
  ] : [
    { name: 'desktop', use: { ...chromiumOnly, viewport: { width: 1366, height: 820 } }, testIgnore: /phone\.spec/ },
    // a phone: Pixel 7 size, touch, mobile user agent (Chromium has no iPhone engine; brand/tools/webkit_journey.mjs is Safari)
    { name: 'phone', use: { ...devices['Pixel 7'], ...chromiumOnly }, testMatch: /phone\.spec\.mjs$/ },
  ],
  webServer: {
    command: 'node serve.js',
    env: { OW_PORT: String(PORT), OW_NO_OPEN: '1' },
    url: `http://localhost:${PORT}/index.html`,
    reuseExistingServer: !CI,
    timeout: 30_000,
  },
});
