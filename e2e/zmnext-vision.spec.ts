import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * Descriptions of events by a vision model: the provider in the settings, and
 * a camera's switches on its Detection page. The seeded server has no zm-next
 * and nobody to describe a picture, so those answers are filled in here.
 */
const MON = SEED.monitors.frontDoor;
const PICTURE = 'A red circle on the left and a blue square on the right, on white.';
const PROVIDERS = [
  { name: 'local', label: 'Local server', needs_key: false, needs_address: false, default_address: 'http://localhost:8080/v1/chat/completions', pictures_leave_network: null },
  { name: 'openai', label: 'OpenAI', needs_key: true, needs_address: false, default_address: 'https://api.openai.com/v1/chat/completions', pictures_leave_network: true },
  { name: 'custom', label: 'Other server', needs_key: false, needs_address: true, default_address: null, pictures_leave_network: null },
];

/** Classic keeps ZoneMinder's own colours (a11y-baseline.json). */
async function seriousFaults(page: Page, skin: string) {
  const axe = new AxeBuilder({ page }).include('#root').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  if (skin === 'classic') axe.disableRules(['color-contrast']);
  const { violations } = await axe.analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id);
}

/** A server that can describe events, with nothing set. Returns what it was sent. */
async function withVision(page: Page) {
  const sent: { settings: Record<string, unknown>[]; switches: unknown[] } = { settings: [], switches: [] };
  let set: Record<string, unknown> = {
    configured: false, provider: null, model: null, server_url: null, allow_data_collection: false, has_key: false, pictures_leave_network: null,
  };
  let switches = { describe_events: false, review_events: false };
  await page.route('**/api/v3/zmnext/vision', async (route) => {
    if (route.request().method() === 'PUT') {
      const { api_key: key, ...rest } = route.request().postDataJSON();
      sent.settings.push(route.request().postDataJSON());
      set = { ...set, ...rest, configured: true, has_key: key === undefined ? set.has_key : Boolean(key), pictures_leave_network: rest.provider === 'openai' };
    }
    await route.fulfill({ json: {
      ...set, problems: [], providers: PROVIDERS, cameras_on: Object.values(switches).some(Boolean) ? 1 : 0, cameras_on_hidden: 0,
    } });
  });
  await page.route('**/api/v3/zmnext/vision/test', (route) => route.fulfill({
    json: { ok: true, answer: 'A red circle and a blue square.', picture: PICTURE, took_ms: 1840, error: null },
  }));
  await page.route(`**/api/v3/monitors/${MON}/vision`, async (route) => {
    if (route.request().method() === 'PUT') {
      switches = route.request().postDataJSON();
      sent.switches.push(switches);
    }
    await route.fulfill({ json: {
      monitor_id: MON, ...switches, in_use: true, provider: set.provider, pictures_leave_network: set.pictures_leave_network, problems: [],
    } });
  });

  await page.route(`**/api/v3/monitors/${MON}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), capture_engine: 'zm-next', capturing: 'Always', analysing: 'Always' } });
  });
  await page.route('**/api/v3/zmnext/plugins', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route(`**/api/v3/monitors/${MON}/{zmnext,pipeline,events}`, (route) => route.fulfill({ status: 404, json: {} }));
  return sent;
}

test.describe('Event descriptions', () => {
  test.skip(seededOnly.condition, seededOnly.reason);
  test.describe.configure({ mode: 'parallel' });

  for (const skin of SKINS) {
    test(`${skin}: an administrator sets a provider, tries it and saves it @flow:vision.set-provider @skin:${skin} @route:settings.vision`, async ({ loggedInPage: page }) => {
      const sent = await withVision(page);
      await gotoSkin(page, '/settings', skin);
      await page.getByRole('link', { name: 'Event Descriptions', exact: true }).click();
      await expect(page).toHaveURL(/\/settings\/vision$/);
      await page.getByLabel('Provider', { exact: true }).selectOption('OpenAI');
      await expect(page.getByText('Pictures leave your network. They go to OpenAI.')).toBeInViewport({ ratio: 1 });
      expect(await seriousFaults(page, skin)).toEqual([]);

      // With the keyboard alone, in the order on the page.
      await page.getByLabel('Provider', { exact: true }).focus();
      await page.keyboard.press('Tab');
      await page.keyboard.type('some-model');
      await page.keyboard.press('Tab');
      await expect(page.getByLabel('Address', { exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.type('not-a-real-key');
      // Safari's Tab passes over buttons unless its user asks for them.
      await page.getByRole('button', { name: 'Test', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText(PICTURE)).toBeVisible();
      expect(sent.settings).toEqual([]);
      expect(await seriousFaults(page, skin)).toEqual([]);

      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('A key is stored. It is never shown.')).toBeVisible();
      expect(sent.settings).toEqual([{ provider: 'openai', model: 'some-model', server_url: null, allow_data_collection: false, api_key: 'not-a-real-key' }]);
      expect(await page.content()).not.toContain('not-a-real-key');

      // A narrow phone.
      await page.setViewportSize({ width: 360, height: 740 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(361);
    });

    test(`${skin}: a camera's descriptions are off until switched on, and say where its pictures go @flow:detection.describe @skin:${skin} @route:monitors.detection`, async ({ loggedInPage: page }) => {
      const sent = await withVision(page);
      await gotoSkin(page, `/monitors/${MON}/detection`, skin);
      const part = page.getByRole('region', { name: 'Describes' });
      const describe = part.getByRole('checkbox', { name: 'Describe events' });
      await expect(describe).toBeDisabled();
      await part.getByRole('link', { name: 'Set up event descriptions' }).click();
      await page.getByLabel('Provider', { exact: true }).selectOption('OpenAI');
      await page.getByLabel('Model', { exact: true }).fill('some-model');
      await page.getByLabel('Key', { exact: true }).fill('not-a-real-key');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('A key is stored. It is never shown.')).toBeVisible();
      await page.goBack();

      await expect(part.getByText('Pictures leave your network. They go to OpenAI.')).toBeVisible();
      await expect(describe).not.toBeChecked();
      expect(await seriousFaults(page, skin)).toEqual([]);
      await describe.check();
      const save = page.getByRole('button', { name: 'Save', exact: true });
      await save.click();
      await expect(save).toBeDisabled();
      expect(sent.switches).toEqual([{ describe_events: true, review_events: false }]);
      await page.reload();
      await expect(describe).toBeChecked();

      // From here on, another provider gets this camera's pictures at once.
      await gotoSkin(page, '/settings/vision', skin);
      await page.getByLabel('Provider', { exact: true }).selectOption('Other server');
      await page.getByLabel('Model', { exact: true }).fill('some-model');
      await page.getByLabel('Address', { exact: true }).fill('http://192.0.2.5/v1');
      await save.click();
      const question = page.getByRole('dialog', { name: 'Send pictures to 192.0.2.5?' });
      await expect(question).toContainText('1 camera will start sending pictures to 192.0.2.5.');
      expect(await seriousFaults(page, skin)).toEqual([]);
      expect(sent.settings).toHaveLength(1);
      await question.getByRole('button', { name: 'Save' }).click();
      await expect(question).toBeHidden();
      expect(sent.settings).toHaveLength(2);
    });
  }
});
