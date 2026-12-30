import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * The Detection page (`/monitors/$id/detection`). The seeded server has no
 * zm-next, so the monitor's engine and zm-next's own answers are filled in
 * here; everything else is the real server.
 */
const MON = SEED.monitors.frontDoor;
const SCHEMA = {
  properties: {
    class_filter: { type: 'array', items: { type: 'integer' }, title: 'Objects to look for', 'x-choices': 'classes' },
    conf_threshold: { type: 'number', title: 'Minimum confidence', minimum: 0, maximum: 1 },
    model_path: { type: 'string', title: 'Model', 'x-choices': 'models' },
    max_fps: { type: 'number', title: 'Frames to look at', minimum: 0, 'x-unit': 'fps' },
  },
};

const PROBLEM = 'Nothing is recorded or detected, because the privacy zone "Yard" can\'t be placed: its points can\'t be read. Draw it again.';
const NO_MODEL = {
  message: 'No detection model is installed (yolox_s.onnx), so cameras on zm-next record but don\'t detect objects. To fetch one, run the command on the server, then restart zm-api.',
  command: '/usr/share/zm-next/fetch_detectors.sh /var/lib/zm-next/models yolox_s',
};
const NAMES = ['person', 'bicycle', 'car'];
/** From a zm-api that says what each model is, with its own default missing. */
const MODELS = {
  default: 'yolox_s.onnx',
  no_model: NO_MODEL,
  models: [
    { name: 'd_fine_s.onnx', class_names: NAMES, input_size: 640, license: 'Apache-2.0', settings: { input_size: 640, conf_threshold: 0.5, model_format: 'd_fine' } },
    { name: 'yolo26n.onnx', class_names: NAMES, license: 'AGPL-3.0', settings: { model_format: 'nms_free' } },
  ],
};
/** Classic keeps ZoneMinder's own colours (a11y-baseline.json). */
async function seriousFaults(page: Page, skin: string) {
  const axe = new AxeBuilder({ page }).include('#root').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  if (skin === 'classic') axe.disableRules(['color-contrast']);
  const { violations } = await axe.analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id);
}

/** `ill`: zm-api says that a zone can't be placed and that it has no model. */
async function withZmNext(page: Page, { ill = false } = {}) {
  const saved: unknown[] = [];
  let settings = {};
  const defaults = { model_path: ill ? MODELS.default : 'yolo26n.onnx', conf_threshold: 0.35, max_fps: 0 };
  await page.route(`**/api/v3/monitors/${MON}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: {
      ...(await response.json()), capture_engine: 'zm-next', zmnext_available: true, capturing: 'Always', analysing: 'Always', recording: 'OnMotion',
    } });
  });
  await page.route('**/api/v3/zmnext/plugins', (route) => route.fulfill({ json: { plugins: [{ kind: 'decode_detect', schema: SCHEMA }] } }));
  await page.route('**/api/v3/zmnext/models', (route) =>
    route.fulfill({ json: ill ? MODELS : { models: [{ name: 'yolo26n.onnx', class_names: ['person', 'bicycle', 'car'] }] } }));
  await page.route(`**/api/v3/monitors/${MON}/zmnext`, (route) => route.fulfill({ json: {
    monitor_id: MON, supervised: true, worker: { state: 'running', failure_reason: null, restart_count: 0 },
    live: { state: 'running', streams: { 0: { state: 'streaming' } }, degraded: {} },
    ...(ill && { problems: [PROBLEM], problem_details: [{ text: PROBLEM, stops_recording: true }] }),
  } }));
  await page.route(`**/api/v3/monitors/${MON}/pipeline`, (route) => route.fulfill({ json: {
    monitor_id: MON, stored: false, graph: { plugins: [{ id: 'detect', kind: 'decode_detect', cfg: {} }] }, no_model: ill ? NO_MODEL : null,
  } }));
  await page.route(`**/api/v3/monitors/${MON}/events`, (route) => route.fulfill({ status: 404, json: {} }));
  await page.route(`**/api/v3/monitors/${MON}/detection`, async (route) => {
    if (route.request().method() === 'PUT') {
      settings = route.request().postDataJSON();
      saved.push(settings);
    }
    await route.fulfill({ json: { monitor_id: MON, settings, defaults, effective: { ...defaults, ...settings }, in_use: true } });
  });
  return saved;
}

test.describe('Detection page', () => {
  test.skip(seededOnly.condition, seededOnly.reason);
  test.describe.configure({ mode: 'parallel' });

  for (const skin of SKINS) {
    test(`${skin}: shows, changes and saves what a monitor looks for @flow:detection.save @skin:${skin} @route:monitors.detection`, async ({ loggedInPage: page }) => {
      const saved = await withZmNext(page);
      await gotoSkin(page, `/monitors/${MON}/detection`, skin);
      const looksFor = page.getByRole('region', { name: 'Looks for' });
      await expect(looksFor.getByLabel('Minimum confidence')).toHaveAttribute('placeholder', 'Default (0.35)');
      await expect(page.getByRole('region', { name: 'Records' })).toContainText('When it finds something');
      await expect(page.getByTestId('detection-working')).toContainText('Working.');

      expect(await seriousFaults(page, skin)).toEqual([]);

      await looksFor.getByRole('combobox', { name: 'Objects to look for' }).selectOption('car');
      await looksFor.getByText('More settings').click();
      await looksFor.getByLabel(/^Frames to look at/).fill('5');
      const save = page.getByRole('button', { name: 'Save', exact: true });
      await save.click();
      await expect(save).toBeDisabled();
      expect(saved).toEqual([{ class_filter: [2], max_fps: 5 }]);

      await page.reload();
      await expect(looksFor.getByText('car', { exact: true }).first()).toBeVisible();
      await looksFor.getByText('More settings').click();
      await expect(looksFor.getByLabel(/^Frames to look at/)).toHaveValue('5');
    });

    test(`${skin}: says why a camera detects nothing, and what a model asks @flow:detection.explain @skin:${skin} @route:monitors.detection`, async ({ loggedInPage: page }) => {
      const saved = await withZmNext(page, { ill: true });
      await gotoSkin(page, `/monitors/${MON}/detection`, skin);
      await expect(page.getByRole('alert')).toContainText([PROBLEM, NO_MODEL.message]);
      expect(await seriousFaults(page, skin)).toEqual([]);

      // With the keyboard alone. The page is on plain http, but localhost has a clipboard; take it away as another host would.
      await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
      await page.getByRole('button', { name: 'Copy' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText('Copied.')).toBeVisible();
      expect(await page.evaluate(() => String(getSelection()))).toBe(NO_MODEL.command);

      const looksFor = page.getByRole('region', { name: 'Looks for' });
      const model = looksFor.getByLabel('Model', { exact: true });
      await expect(model.locator('option:checked')).toHaveText('Default (yolox_s.onnx)');
      await model.selectOption('yolo26n.onnx');
      await expect(looksFor.getByRole('status')).toContainText('AGPL-3.0 sets conditions');
      expect(await seriousFaults(page, skin)).toEqual([]);
      await model.selectOption('d_fine_s.onnx');
      await expect(looksFor.getByText('AGPL-3.0 sets conditions')).toHaveCount(0);
      await expect(looksFor.getByLabel('Minimum confidence')).toHaveAttribute('placeholder', 'Default (0.5)');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect.poll(() => saved).toEqual([{ model_path: 'd_fine_s.onnx' }]);
    });

    test(`${skin}: the watch page says why a camera detects nothing @flow:watch.problems @skin:${skin} @route:monitors.watch`, async ({ loggedInPage: page }) => {
      await withZmNext(page, { ill: true });
      await gotoSkin(page, `/monitors/${MON}`, skin);
      const alert = page.getByRole('alert').filter({ hasText: PROBLEM });
      await expect(alert).toBeInViewport({ ratio: 1 });
      await expect(page.getByText(NO_MODEL.command)).toBeInViewport({ ratio: 1 });

      // A narrow phone: nothing sideways, and the picture is still there.
      await page.setViewportSize({ width: 360, height: 740 });
      await expect(alert).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(361);

      if (skin === 'classic') return;
      // Sideways the notice fills a phone. It scrolls away and leaves the picture its full size.
      for (const [width, height] of [[740, 360], [844, 390]]) {
        await page.setViewportSize({ width, height });
        const stage = page.getByTestId('watch-stage');
        await expect.poll(async () => {
          const region = (await page.getByTestId('watch-scroll').boundingBox())!;
          return region.height < height && (await stage.boundingBox())!.height > region.height * 0.9;
        }).toBe(true);
        await stage.evaluate((el) => el.scrollIntoView({ block: 'end' }));
        await expect(stage).toBeInViewport({ ratio: 0.98 });
      }
    });
  }
});
