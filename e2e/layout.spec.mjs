// Copyright (c) 2026 Destin Jones. Open Overwatch, MIT License (see LICENSE and NOTICE).
// Every screen size: at a small phone, a phone held sideways, a tablet, a low laptop window and a common laptop the main
// controls lie inside the window with nothing over them, panels open and close, and no page scrolls sideways
// (support/layout.mjs). A view boots once and is then resized, as turning a phone does: a software-WebGL boot costs far
// more than a size. The pages without WebGL are tagged @light and also run in Firefox and WebKit (playwright.config.mjs).
import { test, expect, openGlobe, openSolar, openMap } from './support/fixtures.mjs';
import { expectReachable } from './support/layout.mjs';

const PHONE = [[320, 568], [667, 375], [844, 390]], WIDE = [[1024, 600], [1024, 768], [1366, 768]];
const size = async (page, [width, height]) => { await page.setViewportSize({ width, height }); return `${width}x${height}`; };
// a finger: Firefox has no isMobile (its narrow layouts come from the width alone)
const touch = { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: async ({ browserName }, use) => { await use(browserName !== 'firefox'); } };
const mouse = { viewport: { width: 1366, height: 768 } };

test.describe('a finger', () => {
  test.use(touch);

  test('globe: the header, the dock, its sheets, a card and time travel, then a tablet', async ({ page }) => {
    test.slow();
    await openGlobe(page);
    for (const s of PHONE) await test.step(s.join('x'), async () => {
      const at = await size(page, s);
      await expect(page.locator('body')).toHaveClass(/\bm\b/);
      await expectReachable(page, at, ['#mdock'], { min: 5 });
      await expectReachable(page, at, ['#opsRail']);
      await page.locator('#mdock [data-tab="explore"]').click();
      await expectReachable(page, at, ['#msheet'], { min: 4 });
      await page.locator('#msheet [data-go="eclipses"]').click();
      await expect(page.locator('#card .cj').first()).toBeVisible({ timeout: 30000 });
      await expectReachable(page, at, ['#card', '#card .x', '#mdock']);
      await page.locator('#card .x').click();
      await expect(page.locator('#card')).toBeHidden();
      await page.locator('#mdock [data-tab="layers"]').click();
      await expectReachable(page, at, ['#dock', '#mdock'], { min: 2 });
      await page.locator('#mdock [data-tab="layers"]').click();
      await expect(page.locator('#dock')).toBeHidden();
      await page.locator('#mdock [data-tab="explore"]').click();
      await page.locator('#msheet [data-go="history"]').click();
      await expectReachable(page, at, ['#tt', '#tt .x', '#mdock']);
      await page.locator('#tt .x').click();
      await expect(page.locator('#tt')).toBeHidden();
    });
    // the same page on a tablet: the wide layout takes over, zoom pad and all
    const at = await size(page, [1024, 768]);
    await expect(page.locator('body')).not.toHaveClass(/\bm\b/);
    await expectReachable(page, at, ['#top', '#dock', '#band', '#navpad'], { min: 2 });
  });

  test('Solar System: the header, the menu, search and a list', async ({ page }) => {
    test.slow();
    await openSolar(page);
    for (const s of PHONE) await test.step(s.join('x'), async () => {
      const at = await size(page, s);
      await expectReachable(page, at, ['#top'], { min: 3 });
      await expectReachable(page, at, ['#band']);
      await page.locator('#menuBtn').click();
      await expectReachable(page, at, ['#dock'], { min: 3 });
      await page.locator('#bMissions').click();
      await expectReachable(page, at, ['#list', '#listX', '#top']);
      await page.locator('#listX').click();
      await expect(page.locator('#list')).toBeHidden();
      if (await page.locator('#dock').isVisible()) await page.locator('#menuBtn').click();
      await expect(page.locator('#dock')).toBeHidden();
      await page.locator('#q').fill('saturn');
      await expect(page.locator('#hits button').first()).toContainText('Saturn');
      await expectReachable(page, at, ['#hits']);
      await page.locator('#q').fill('');
      await expect(page.locator('#hits')).toBeHidden();
    });
  });

  test('2D map: Enter without scrolling, then both sheets with working rows @light', async ({ page }) => {
    await size(page, [667, 375]);
    await page.goto('open-overwatch.html');
    await expectReachable(page, '667x375', ['#enterSilent']);   // a short splash once left it under the edge
    await openMap(page);
    for (const s of PHONE) await test.step(s.join('x'), async () => {
      const at = await size(page, s);
      await expectReachable(page, at, ['#top', '#mobilebar'], { min: 3 });
      await page.locator('#mobilebar [data-sheet="rail"]').click();
      await expectReachable(page, at, ['#rail', '#mobilebar'], { min: 3 });
      // the layer list has a height of its own: a row in it answers (it was 0 px high for a while)
      const box = page.locator('#rail input[type="checkbox"]').first(), row = page.locator('#rail label.layer').first();
      await row.scrollIntoViewIfNeeded();
      const was = await box.isChecked();
      await row.locator('.nm, .name, span').first().click();
      await expect(box).toBeChecked({ checked: !was });
      await page.locator('#mobilebar [data-sheet="panel"]').click();
      await expect(page.locator('#rail')).toBeHidden();
      await expectReachable(page, at, ['#panel', '#panel .tabs', '#mobilebar']);
      await page.locator('#mobilebar [data-sheet="none"]').click();
      await expect(page.locator('#panel')).toBeHidden();
    });
  });
});

test.describe('a mouse', () => {
  test.use(mouse);

  test('globe: the header, Layers, the band, a card with time travel beside it', async ({ page }) => {
    test.slow();
    await openGlobe(page);
    for (const s of WIDE) await test.step(s.join('x'), async () => {
      const at = await size(page, s);
      await expectReachable(page, at, ['#top', '#dock', '#band', '#navpad'], { min: 2 });
      await expectReachable(page, at, ['#opsRail']);
      await page.locator('#btnDock').click();
      await expect(page.locator('#dock')).toBeHidden();
      await page.locator('#btnDock').click();
      await expect(page.locator('#dock')).toBeVisible();
      await page.locator('#band [data-go="eclipses"]').click();
      await expect(page.locator('#card .cj').first()).toBeVisible({ timeout: 30000 });
      await expectReachable(page, at, ['#top', '#card', '#card .x', '#band']);
      await page.locator('#band [data-go="history"]').click();
      await expectReachable(page, at, ['#tt', '#tt .x', '#card .x', '#band']);
      await page.locator('#tt .x').click();
      await expect(page.locator('#tt')).toBeHidden();
      if (await page.locator('#card').isVisible()) await page.locator('#card .x').click();
      await expect(page.locator('#card')).toBeHidden();
    });
  });

  test('Solar System: the header on one row, the layers, the ladder and a list', async ({ page }) => {
    test.slow();
    await openSolar(page);
    for (const s of WIDE) await test.step(s.join('x'), async () => {
      const at = await size(page, s);
      await expectReachable(page, at, ['#top', '#dock', '#band'], { min: 3 });
      await page.locator('#bMissions').click();
      await expectReachable(page, at, ['#list', '#listX', '#top', '#band']);
      await page.locator('#listX').click();
      await expect(page.locator('#list')).toBeHidden();
    });
  });

  test('2D map: the header, the layer rail and the intel panel @light', async ({ page }) => {
    await openMap(page);
    for (const s of WIDE) await test.step(s.join('x'), async () => {
      const at = await size(page, s);
      await expectReachable(page, at, ['#top', '#rail', '#panel'], { min: 3 });
      const list = await page.locator('#layers').boundingBox();
      expect(list.height, `${at}: room for the layer list`).toBeGreaterThan(150);
    });
  });
});

for (const [who, use, sizes] of /** @type {any} */ ([['a finger', touch, PHONE], ['a mouse', mouse, WIDE]])) test.describe(`${who}, pages`, () => {
  test.use(use);

  test('landing: the bar, the menu when it folds, and the first buttons @light', async ({ page }) => {
    await page.goto('index.html', { waitUntil: 'domcontentloaded' });   // WebKit holds the load event for the hero video
    for (const s of sizes) await test.step(s.join('x'), async () => {
      const at = await size(page, s);
      await page.evaluate(() => scrollTo(0, 0));
      await expectReachable(page, at, ['#nav'], { min: 2 });
      const menu = page.locator('#menuBtn');
      if (await menu.isVisible()) {
        await menu.click();
        await expectReachable(page, at, ['#navLinks'], { min: 3 });
        await menu.click();
        await expect(page.locator('#navLinks')).toBeHidden();
      } else await expectReachable(page, at, ['#navLinks'], { min: 5 });
      for (const b of await page.locator('.hero .cta a').all()) { await b.scrollIntoViewIfNeeded(); await b.click({ trial: true }); }   // on the page and hit where it is clicked
    });
  });

  test('Tonight: the header, both choices, then the whole card @light', async ({ page }) => {
    await page.goto('tonight.html');
    await expect(page.locator('#tnGreen')).toBeVisible();
    for (const s of sizes) await test.step(s.join('x') + ' asks', async () => {
      const at = await size(page, s);
      await expectReachable(page, at, ['header'], { min: 2 });
      for (const id of ['#tnLoc', '#tnGreen']) await page.locator(id).click({ trial: true });
    });
    await page.locator('#tnGreen').click();
    await expect(page.locator('#card')).toContainText('Saturn', { timeout: 60000 });
    for (const s of sizes) await test.step(s.join('x') + ' answers', async () => {
      const at = await size(page, s);
      await page.evaluate(() => scrollTo(0, 0));
      await expectReachable(page, at, ['header', '#card'], { min: 0 });
    });
  });
});
