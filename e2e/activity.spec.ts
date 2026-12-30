import fs from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * The activity log (`/activity`). Not every zm-api keeps one, and what it
 * holds depends on the tests that ran before, so its answers are filled in
 * here. Everything else is the real server's.
 */
const DRIVEWAY = SEED.monitors.driveway;
const NAME = SEED.monitors.names[DRIVEWAY];

const entry = (id: number, more: object) => ({
  id, time: `2026-12-30T01:0${id}:00Z`, actor: 'user', user_id: 7, user_name: 'alex', credential: 'session',
  client_ip: '192.0.2.21', object_id: null, object_name: null, result: 'success', status: 200, changes: [], details: {}, server_id: null,
  ...more,
});
const ENTRIES = [
  entry(3, {
    user_id: 8, user_name: 'sam', client_ip: '192.0.2.77', action: 'monitor.delete', object_kind: 'monitor',
    object_id: String(DRIVEWAY), object_name: NAME, result: 'denied', status: 403,
  }),
  entry(2, {
    action: 'monitor.update', object_kind: 'monitor', object_id: String(DRIVEWAY), object_name: NAME,
    changes: [{ field: 'path', old: 'rtsp://***@192.0.2.20/***', new: 'rtsp://***@192.0.2.21/***', masked: true }],
  }),
  entry(1, { action: 'auth.login', object_kind: 'session', credential: 'password' }),
];
const CSV = 'id,time,user_name,action,result\r\n3,2026-12-30T01:03:00Z,sam,monitor.delete,denied\r\n';

async function withLog(page: Page) {
  const asked: string[] = [];
  await page.route('**/api/v3/audit?*', (route) => {
    const { search, searchParams } = new URL(route.request().url());
    asked.push(search);
    const items = ENTRIES.filter((e) => ['user_name:user', 'result:result', 'object_kind:object_kind', 'object_id:object_id'].every((pair) => {
      const [field, param] = pair.split(':');
      const want = searchParams.get(param);
      return want === null || (e as Record<string, unknown>)[field] === want;
    }));
    return route.fulfill({ json: { items, total: items.length, per_page: 50, current_page: 1, last_page: 1 } });
  });
  await page.route('**/api/v3/audit/export*', (route) => {
    asked.push(new URL(route.request().url()).search);
    return route.fulfill({
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="audit-2026-12-30.csv"' },
      body: CSV,
    });
  });
  return asked;
}

test.describe('Activity log', () => {
  test.skip(seededOnly.condition, seededOnly.reason);
  test.describe.configure({ mode: 'parallel' });

  for (const skin of SKINS) {
    test(`${skin}: shows who did what, narrows it and downloads it @flow:activity.find-and-open @skin:${skin} @route:activity`, async ({ loggedInPage: page }) => {
      const asked = await withLog(page);
      await gotoSkin(page, '/activity', skin);
      const list = page.getByRole('list', { name: 'Activity', exact: true });
      const lines = list.getByRole('button', { expanded: false });
      await expect(lines).toHaveCount(3);
      await expect(lines.nth(0)).toContainText(`sam tried to delete monitor ${NAME}`);
      await expect(lines.nth(0)).toContainText('Refused');
      await expect(lines.nth(2)).toContainText('alex signed in');

      await lines.nth(1).press('Enter');
      const changes = page.getByRole('table', { name: 'Changed fields' });
      await expect(changes).toContainText('rtsp://***@192.0.2.20/***');
      await expect(changes).toContainText('rtsp://***@192.0.2.21/***');

      const axe = new AxeBuilder({ page }).include('#root').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
      // Classic keeps ZoneMinder's own colours (a11y-baseline.json).
      if (skin === 'classic') axe.disableRules(['color-contrast']);
      const { violations } = await axe.analyze();
      expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

      await page.getByRole('button', { name: /^Filters/ }).click();
      const form = page.getByRole('form', { name: 'Activity filters' });
      await form.getByLabel('Person').fill('sam');
      await form.getByLabel('Result').selectOption({ label: 'Refused' });
      await form.getByRole('button', { name: 'Apply filters' }).click();
      await expect(page).toHaveURL(/\/activity\?(?=.*user=sam)(?=.*result=denied)/);
      await expect(lines).toHaveCount(1);

      // The address alone brings the same entries back.
      await page.reload();
      await expect(page.getByRole('button', { name: 'Remove filter: sam' })).toBeVisible();
      await expect(lines).toHaveCount(1);

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download CSV' }).click(),
      ]);
      expect(download.suggestedFilename()).toBe('audit-2026-12-30.csv');
      expect(await fs.readFile(await download.path(), 'utf8')).toBe(CSV);
      expect(asked.at(-1)).toMatch(/(?=.*user=sam)(?=.*result=denied)/);
    });
  }

  test('a monitor leads to its own history @route:activity', async ({ loggedInPage: page }) => {
    await withLog(page);
    await gotoSkin(page, `/monitors/${DRIVEWAY}`, 'modern');
    await page.getByRole('link', { name: 'Who changed this monitor' }).click();
    await expect(page).toHaveURL(new RegExp(`/activity\\?object_kind=monitor&object_id=${DRIVEWAY}$`));
    await expect(page.getByRole('list', { name: 'Activity', exact: true }).getByRole('listitem')).toHaveCount(2);
  });

  test('without a log on the server, the page says so and the menu leaves it out @route:activity', async ({ loggedInPage: page }) => {
    await page.route('**/api/v3/audit?*', (route) => route.fulfill({ status: 404, json: { error: 'Not found' } }));
    await gotoSkin(page, '/activity', 'modern');
    await expect(page.getByRole('heading', { name: 'No activity log on this server' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Audit', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Activity', exact: true })).toHaveCount(0);
  });

  test('the filters stay inside a narrow phone @route:activity', async ({ loggedInPage: page }) => {
    await withLog(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await gotoSkin(page, '/activity', 'modern');
    await page.getByRole('button', { name: /^Filters/ }).click();
    const box = await page.getByRole('form', { name: 'Activity filters' }).locator('xpath=..').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
  });
});
