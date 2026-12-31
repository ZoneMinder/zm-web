import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';
import { cameraSends, picturesSent, withCamera } from './helpers/camera';
import { SEED } from './seed/seed-data';

/**
 * A camera that stops sending leaves its last picture up, on a connection
 * that still says "connected". Every live view must say so on the picture.
 */
const NO_PICTURE = /No picture (since \d|yet)/;
const MON = SEED.monitors.frontDoor;

test.describe.configure({ mode: 'parallel' });

/** The LIVE marks on the page: a word, or on a wall a dot with that label. */
const live = (page: Page) => page.getByText(/^LIVE/).or(page.getByLabel('LIVE', { exact: true }));
const stopped = (page: Page) => page.getByTestId('picture-stopped').filter({ hasText: NO_PICTURE });

test.describe('A picture that stopped', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  // What the players were doing, for a failure in a browser not at hand.
  test.afterEach(async ({ loggedInPage: page }, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) return;
    const videos = await page.evaluate(() => [...document.querySelectorAll('video')].map((v) => ({
      paused: v.paused, readyState: v.readyState, width: v.videoWidth, clock: v.currentTime,
      counted: v.getVideoPlaybackQuality?.().totalVideoFrames, error: v.error?.message,
      tracks: v.srcObject instanceof MediaStream
        ? v.srcObject.getTracks().map((t) => `${t.kind} ${t.readyState}${t.muted ? ' muted' : ''}`)
        : null,
    })));
    const sent = await page.evaluate(() => window.e2ePictures);
    await testInfo.attach('players', { body: JSON.stringify({ sent, videos }), contentType: 'text/plain' });
  });

  for (const skin of SKINS) {
    test(`${skin}: the watch page says since when, and takes it back @flow:watch.picture-stopped @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }) => {
      test.skip(!(await withCamera(page)), 'no canvas streams in this browser');
      await gotoSkin(page, `/monitors/${MON}`, skin);
      const fps = page.getByTitle('Viewing FPS');
      await expect(fps).toHaveText(/\d/, { timeout: 15_000 });
      if (skin === 'modern') await expect(live(page)).toBeVisible();
      await expect(stopped(page)).toHaveCount(0);

      await cameraSends(page, 0);
      await expect(stopped(page)).toBeVisible({ timeout: 12_000 });
      await expect(live(page)).toHaveCount(0);
      await expect(page.getByText(/^View: |^\d+(\.\d+)? fps$/).and(fps)).toHaveCount(0);

      await cameraSends(page, 10);
      await expect(stopped(page)).toHaveCount(0, { timeout: 5_000 });
      await expect(fps).toHaveText(/\d/);
      if (skin === 'modern') await expect(live(page)).toBeVisible();
    });

    test(`${skin}: a slow camera and a paused player are left alone @route:monitors.watch`, async ({ loggedInPage: page }) => {
      test.skip(!(await withCamera(page)), 'no canvas streams in this browser');
      await gotoSkin(page, `/monitors/${MON}`, skin);
      await expect(page.getByTitle('Viewing FPS')).toHaveText(/\d/, { timeout: 15_000 });
      // Fails as soon as a warning shows, however short.
      const warned = page.getByTestId('picture-stopped').getByText(NO_PICTURE)
        .waitFor({ state: 'attached', timeout: 25_000 }).then(() => true, () => false);
      await cameraSends(page, 0.5);
      await picturesSent(page, 7);
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      expect(await warned).toBe(false);
    });

    for (const [name, path] of [['montage', '/montage'], ['cycle', '/cycle']]) {
      test(`${skin}: ${name} says so on the picture @route:${name}`, async ({ loggedInPage: page }) => {
        test.skip(!(await withCamera(page)), 'no canvas streams in this browser');
        await gotoSkin(page, path, skin);
        await expect(live(page).first()).toBeVisible({ timeout: 15_000 });
        await cameraSends(page, 0);
        await expect(stopped(page).first()).toBeVisible({ timeout: 25_000 });
        // A tile that had shown a single picture waits longest.
        await expect(live(page)).toHaveCount(0, { timeout: 20_000 });
      });
    }
  }

  test('modern: the console tiles say so on the picture @route:console', async ({ loggedInPage: page }) => {
    test.skip(!(await withCamera(page)), 'no canvas streams in this browser');
    await gotoSkin(page, '/', 'modern');
    await expect(live(page).first()).toBeVisible({ timeout: 15_000 });
    await cameraSends(page, 0);
    await expect(stopped(page).first()).toBeVisible({ timeout: 25_000 });
    await expect(live(page)).toHaveCount(0, { timeout: 20_000 });
    await cameraSends(page, 10);
    await expect(live(page).first()).toBeVisible({ timeout: 5_000 });
  });
});
