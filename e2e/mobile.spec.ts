import type { Page } from '@playwright/test';
import { test, expect, eventLink, gotoSkin, SKINS, seededOnly } from './fixtures';
import { cameraSends, withCamera } from './helpers/camera';
import { SEED } from './seed/seed-data';

/**
 * The 390 px project (see the `mobile` project in playwright.config.ts, which
 * is the only one that runs this file). A phone-sized subset of the routes an
 * operator actually opens on a phone: the console, the events list, one
 * camera and settings.
 *
 * Two things are checked everywhere. Nothing may scroll the page sideways —
 * the classic dense tables and the modern stat rows have both done it — and
 * the navigation has to be reachable, which below `lg` means the off-canvas
 * drawer in the modern shell.
 */
const PAGES: Array<{ key: string; path: string; tag: string }> = [
  { key: 'console', path: '/', tag: '@route:console' },
  { key: 'events', path: '/events', tag: '@route:events.list' },
  { key: 'search', path: '/events/search', tag: '@route:events.search' },
  { key: 'findings', path: '/events/results', tag: '@route:events.results' },
  { key: 'activity', path: '/activity', tag: '@route:activity' },
  { key: 'redact', path: `/events/${SEED.events.withFrames[1]}/redact`, tag: '@route:events.redact' },
  { key: 'watch', path: `/monitors/${SEED.monitors.frontDoor}`, tag: '@route:monitors.watch' },
  { key: 'settings', path: '/settings', tag: '@route:settings.options' },
];

/**
 * True when the document is wider than the viewport. Measured on
 * `documentElement`, so an inner container with its own `overflow-x: auto`
 * (the intended pattern for a wide table) does not count.
 */
async function overflowsSideways(page: Page): Promise<{ scrollWidth: number; innerWidth: number }> {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
}

// Nothing here writes to the stack, so its tests run side by side instead of
// one after another on a single worker.
test.describe.configure({ mode: 'parallel' });

test.describe('Mobile (390 px)', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    for (const { key, path, tag } of PAGES) {
      test(`${skin}: ${key} fits the viewport ${tag}`, async ({ loggedInPage: page }) => {
        await gotoSkin(page, path, skin);
        await page.waitForLoadState('networkidle').catch(() => {});

        const { scrollWidth, innerWidth } = await overflowsSideways(page);
        // 1 px of slop for sub-pixel layout rounding.
        expect(
          scrollWidth,
          `${skin}/${key} scrolls sideways at ${innerWidth}px — a wide child needs its own overflow-x container`,
        ).toBeLessThanOrEqual(innerWidth + 1);
      });
    }

    test(`${skin}: the primary navigation is reachable @route:console`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/', skin);

      if (skin === 'modern') {
        // Below `lg` the sidebar is an off-canvas drawer behind the header
        // button; the nav must not be sitting on screen already.
        const menu = page.getByRole('button', { name: /open menu/i });
        await expect(menu).toBeVisible();
        await expect(menu).toHaveAttribute('aria-expanded', 'false');

        await menu.click();
        await expect(menu).toHaveAttribute('aria-expanded', 'true');
        const drawerNav = page.getByRole('navigation', { name: 'Main' });
        await expect(drawerNav).toBeVisible();
        await expect(drawerNav.getByRole('link', { name: 'Events' })).toBeVisible();

        await page.getByRole('button', { name: /close menu/i }).click();
        await expect(menu).toHaveAttribute('aria-expanded', 'false');
      } else {
        // ZoneMinder folds its nav behind a toggler below Bootstrap's `md`.
        const toggle = page.getByRole('button', { name: 'Toggle navigation' });
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        const nav = page.getByRole('navigation', { name: 'Main' });
        await expect(nav).toHaveCount(0);
        await toggle.click();
        await expect(nav).toBeVisible();
        await nav.getByRole('link', { name: 'Events', exact: true }).click();
        await expect(page).toHaveURL(/\/events/);
        await expect(nav).toHaveCount(0);
      }
    });

    test(`${skin}: a wide table scrolls inside itself, not the page @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/events', skin);
      await page.getByTestId('default-hour-hint').getByRole('button', { name: /clear/i }).click();
      await expect(eventLink(page, SEED.events.last).first()).toBeVisible({
        timeout: 15_000,
      });

      const { scrollWidth, innerWidth } = await overflowsSideways(page);
      expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);
    });
  }

  // A phone opens the watch page to see the picture, so the picture gets the
  // screen: the full width upright, with the details below it, and the full
  // height on its side. Beside a fixed-width panel it was 38 px wide.
  for (const [width, height] of [[360, 740], [390, 844], [740, 360], [844, 390]]) {
    for (const lang of ['en', 'ar']) {
      test(`modern: the watch picture takes the screen at ${width}x${height} in ${lang} @route:monitors.watch`, async ({
        loggedInPage: page,
      }) => {
        await page.setViewportSize({ width, height });
        await page.evaluate((l) => localStorage.setItem('zm-lang', l), lang);
        await gotoSkin(page, `/monitors/${SEED.monitors.frontDoor}`, 'modern');
        await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');

        const stage = page.getByTestId('watch-stage');
        // Without the scrollbar, which WebKit gives a width of its own.
        const room = await page.getByTestId('watch-scroll').evaluate((el) => el.clientWidth);
        await expect
          .poll(async () => {
            const picture = await stage.boundingBox();
            const region = await page.getByTestId('watch-scroll').boundingBox();
            if (!picture || !region) return 'no box';
            // As wide as the screen, or as tall as the space there is.
            const fills = picture.width >= room - 2 || picture.height >= region.height * 0.9;
            const whole = picture.y >= region.y - 1
              && picture.y + picture.height <= region.y + region.height + 1
              && picture.x >= -1 && picture.x + picture.width <= width + 1;
            const shaped = Math.abs(picture.width / picture.height - 16 / 9) < 0.12;
            return fills && whole && shaped ? 'fills'
              : `${JSON.stringify(picture)} in ${JSON.stringify(region)}`;
          }, { timeout: 15_000 })
          .toBe('fills');

        const picture = (await stage.boundingBox())!;
        const panel = page.locator('main aside');
        const panelBox = (await panel.boundingBox())!;
        // The widest phones have room for the panel beside the picture.
        const beside = panelBox.x >= picture.x + picture.width - 1
          || panelBox.x + panelBox.width <= picture.x + 1;
        if (width < 768 || !beside) {
          expect(panelBox.y).toBeGreaterThanOrEqual(picture.y + picture.height - 1);
          expect(panelBox.width).toBeGreaterThanOrEqual(room - 2);
        }
        await panel.scrollIntoViewIfNeeded();
        await expect(panel).toBeInViewport();

        const { scrollWidth, innerWidth } = await overflowsSideways(page);
        expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);
      });
    }
  }

  // The bars that hold them hid what didn't fit, and nothing scrolled to it.
  test('modern: every control of the watch page can be reached @route:monitors.watch', async ({ loggedInPage: page }) => {
    test.skip(!(await withCamera(page, { sound: true })), 'no canvas streams in this browser');
    await gotoSkin(page, `/monitors/${SEED.monitors.frontDoor}`, 'modern');
    await expect(page.getByTitle('Viewing FPS')).toHaveText(/\d/, { timeout: 15_000 });
    for (const name of ['Unmute', 'Fullscreen', 'Pause', 'Stop', 'Force Alarm', 'Edit configuration']) {
      const button = page.getByRole('button', { name, exact: true });
      await expect(button).toBeVisible();
      // What a finger at its middle would touch, without scrolling first.
      expect(await button.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }), name).toBe(true);
    }
  });

  test('modern: an event has its details below the picture @route:events.detail', async ({ loggedInPage: page }) => {
    await gotoSkin(page, `/events/${SEED.events.withFrames[0]}`, 'modern');
    const picture = page.getByTestId('event-player');
    const details = page.getByTestId('event-sidebar');
    await expect(details).toBeVisible();
    await expect.poll(async () => (await picture.boundingBox())!.width).toBeGreaterThan(350);
    const box = (await picture.boundingBox())!;
    const below = (await details.boundingBox())!;
    expect(below.y).toBeGreaterThan(box.y + box.height);
    expect(below.width).toBeGreaterThan(350);
    // Its region is hardly taller than the picture, or the page opens on a void.
    const region = await picture.evaluate((el) => el.parentElement!.parentElement!.clientHeight);
    expect(region - box.height).toBeLessThan(60);
  });

  for (const skin of SKINS) {
    test(`${skin}: a picture that stopped says so inside the picture @route:monitors.watch`, async ({ loggedInPage: page }) => {
      test.skip(!(await withCamera(page)), 'no canvas streams in this browser');
      await gotoSkin(page, `/monitors/${SEED.monitors.frontDoor}`, skin);
      await expect(page.getByTitle('Viewing FPS')).toHaveText(/\d/, { timeout: 15_000 });
      await cameraSends(page, 0);
      const words = page.getByText(/^No picture since \d/);
      await expect(words).toBeVisible({ timeout: 12_000 });
      const stage = (await page.getByTestId('watch-stage').boundingBox())!;
      const box = (await words.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(stage.x);
      expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width);
      expect(box.y).toBeGreaterThanOrEqual(stage.y);
      expect(box.y + box.height).toBeLessThanOrEqual(stage.y + stage.height);
      await cameraSends(page, 10);
      await expect(words).toHaveCount(0, { timeout: 5_000 });
    });
  }

  // On its side a phone shows little but the picture, so a swipe over the
  // picture has to scroll. The finger moves over the Chrome DevTools Protocol:
  // Playwright's touchscreen only taps, and Chrome's ready-made swipe
  // (synthesizeScrollGesture) scrolls nothing in the Linux Chrome of the CI.
  test('modern: a swipe over the watch picture scrolls to the details @route:monitors.watch', async ({
    loggedInPage: page, browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'needs the Chrome DevTools Protocol');
    await page.setViewportSize({ width: 740, height: 360 });
    await gotoSkin(page, `/monitors/${SEED.monitors.frontDoor}`, 'modern');
    // No camera streams here, so the "Stream not active" cover lies over the
    // video. Let the swipe through to the video, as when it plays.
    await page.addStyleTag({
      content: '[data-testid=watch-stage] > div > :not(:has(video)) { pointer-events: none }',
    });
    const box = (await page.getByTestId('watch-stage').boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const x = box.x + box.width / 4;
    const bottom = box.y + box.height * 0.9;
    // Chrome drops a swipe when what lies under the finger is replaced, as when
    // the player goes from "Stream not active" to connecting. So swipe again.
    await expect(async () => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: bottom }] });
      for (let moved = 15; moved <= 180; moved += 15) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: bottom - moved }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const scrolled = await page.getByTestId('watch-scroll').evaluate((el) => el.scrollTop);
      expect(scrolled).toBeGreaterThan(100);
    }).toPass({ timeout: 15_000 });
  });
});
