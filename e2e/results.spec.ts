import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, apiFetch, gotoSkin, SKINS, seededOnly } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * Plates, speeds, faces and reviews (`/events/results`). The seeded server has
 * no zm-next to find any, so its five result routes are filled in here; the
 * events, monitors and everything else are the real server's.
 */
const EVENT = SEED.events.withFrames[1];
const DOOR = SEED.monitors.names[SEED.monitors.frontDoor];

async function withFindings(page: Page) {
  const asked: string[] = [];
  const { body } = await apiFetch(page, `/api/v3/events/${EVENT}`);
  const start = Date.parse((body as { start_date_time: string }).start_date_time);
  const at = (seconds: number) => new Date(start + seconds * 1000).toISOString();
  const base = { event_id: EVENT, monitor_id: SEED.monitors.frontDoor, track_id: 1, label: 'car' };
  const plate = {
    ...base, id: 1, plate: 'E2E123', result: 'confident', confidence: 0.94, views: 9, plate_px: 90,
    first_seen_at: at(4), occurred_at: at(6), direction: 'towards', watchlisted: true,
  };
  const speed = {
    ...base, id: 1, kmh: 47.3, margin_kmh: 1.6, occurred_at: at(5), direction: 'forward',
    length_m: 4, distance_m: 18, frames: 30, limit_kmh: 40, over_limit: true,
  };
  const face = { ...base, id: 1, name: 'Test Person', similarity: 0.8, frames: 9, first_seen_at: at(8), occurred_at: at(12) };
  const review = (id: number, rating: string | null, summary: string) => ({
    ...base, id, kind: rating ? 'review' : 'description', rating, summary, mode: 'montage', model: 'm', provider: 'local', occurred_at: at(9),
  });
  const reviews = [review(1, 'urgent', 'Someone tries the door twice.'), review(2, 'unusual', 'A car waits outside.'), review(3, null, 'A quiet street.')];
  const list = (items: object[]) => ({ items, total: items.length, per_page: 50, current_page: 1, last_page: 1 });

  await page.route(/\/api\/v3\/(plates|speeds|faces|reviews)(\?|$)/, (route) => {
    const { pathname, search } = new URL(route.request().url());
    asked.push(pathname.replace('/api/v3/', '') + search);
    const rows = { plates: [plate], speeds: [speed], faces: [face], reviews }[pathname.split('/').pop() as 'plates'];
    return route.fulfill({ json: list(rows) });
  });
  await page.route('**/api/v3/events/*/results', (route) => route.fulfill(
    route.request().url().includes('/events/0/')
      ? { status: 404, json: { error_message: 'EVENT not found' } }
      : { json: { event_id: EVENT, monitor_id: base.monitor_id, plates: [plate], speeds: [speed], faces: [face], reviews } },
  ));
  return asked;
}

async function expectNoAxeViolations(page: Page, skin: string) {
  const axe = new AxeBuilder({ page }).include('#root').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  // Classic keeps ZoneMinder's own colours (a11y-baseline.json).
  if (skin === 'classic') axe.disableRules(['color-contrast']);
  const { violations } = await axe.analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
}

test.describe('Findings', () => {
  test.skip(seededOnly.condition, seededOnly.reason);
  test.describe.configure({ mode: 'parallel' });

  for (const skin of SKINS) {
    test(`${skin}: finds a plate and plays its event @flow:results.find-plate-and-play @skin:${skin} @route:events.results`, async ({ loggedInPage: page }) => {
      const asked = await withFindings(page);
      await gotoSkin(page, '/events/results', skin);
      const row = page.getByRole('table', { name: 'Plates' }).getByRole('row').nth(1);
      await expect(row).toContainText('E2E123');
      await expect(row).toContainText(DOOR);

      await page.getByRole('searchbox', { name: 'Number plate' }).fill('e2e-1');
      await page.keyboard.press('Enter');
      await expect.poll(() => asked.at(-1)).toContain('plate=E2E1&match=partial');
      await page.getByRole('button', { name: 'On the watchlist' }).click();
      await expect.poll(() => asked.at(-1)).toContain('watchlisted=true');
      // What was searched for is in no place the browser keeps.
      await expect(page).toHaveURL(/\/events\/results\?watchlisted=true$/);
      const kept = await page.evaluate(() => JSON.stringify([
        location.href, history.state, document.title, { ...localStorage }, { ...sessionStorage },
      ]));
      expect(kept).not.toContain('E2E1');
      await expectNoAxeViolations(page, skin);

      await row.getByRole('link', { name: new RegExp(`^Play event ${EVENT}`) }).click();
      await expect(page).toHaveURL(new RegExp(`/events/${EVENT}\\?at=\\d+$`));
      await page.goBack();
      await expect(page.getByRole('searchbox', { name: 'Number plate' })).toHaveValue('E2E1');
    });
  }

  test('modern: speeds, faces and reviews, and the event they came from @skin:modern @route:events.results', async ({ loggedInPage: page }) => {
    await withFindings(page);
    await gotoSkin(page, '/events/results?kind=speeds', 'modern');
    await page.getByRole('combobox', { name: 'Unit' }).selectOption('mph');
    await expect(page.getByRole('table', { name: 'Speeds' })).toContainText('29.4 ± 1.0 mph');
    await expect(page.getByRole('table', { name: 'Speeds' })).toContainText('Over the limit');
    await expectNoAxeViolations(page, 'modern');

    await page.getByRole('navigation', { name: 'Kind of finding' }).getByRole('link', { name: 'Faces' }).click();
    await expect(page.getByRole('table', { name: 'Faces' })).toContainText('Test Person');
    await page.getByRole('navigation', { name: 'Kind of finding' }).getByRole('link', { name: 'Reviews' }).click();
    await expect(page.getByRole('table', { name: 'Reviews' })).toContainText('Urgent');
    await expectNoAxeViolations(page, 'modern');

    await page.goto(`/events/${EVENT}`);
    await expect(page.getByTestId('event-findings')).toContainText('E2E123');
    await expectNoAxeViolations(page, 'modern');
  });

  test('modern: the filters fit on a small phone, on every tab @skin:modern @route:events.results', async ({ loggedInPage: page }) => {
    await withFindings(page);
    await page.setViewportSize({ width: 360, height: 740 });
    for (const kind of ['plates', 'speeds', 'faces', 'reviews']) {
      await gotoSkin(page, `/events/results?kind=${kind}`, 'modern');
      await page.getByRole('button', { name: 'Filters' }).click();
      await expect(page.getByRole('button', { name: 'Apply filters' })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('combobox', { name: 'Monitor' })).toBeInViewport({ ratio: 1 });
    }
  });
});
