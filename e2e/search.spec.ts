import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, apiFetch, gotoSkin, SKINS, seededOnly } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * Event search (`/events/search`). The seeded server has it off and no model
 * to run it, so the answers of its search routes are filled in here;
 * the events, monitors and everything else are the real server's.
 */
const [FIRST, SECOND] = SEED.events.withFrames;

async function withSearch(page: Page) {
  const asked: string[] = [];
  const hit = async (id: number, offset: number, snippet: string) => {
    const { body } = await apiFetch(page, `/api/v3/events/${id}`);
    const event = body as { monitor_id: number; start_date_time: string };
    const start = Date.parse(event.start_date_time) / 1000;
    return { event_id: id, monitor_id: event.monitor_id, ts: start + offset, score: 1, snippet, url: `/api/v3/events/${id}` };
  };
  const person = await hit(FIRST, 4, 'A person walks up to the front door.');
  const car = await hit(SECOND, 20, 'A red car parks on the driveway.');
  await page.route('**/api/v3/search/status', (route) => route.fulfill({ json: { enabled: true, backend: 'mariadb' } }));
  await page.route('**/api/v3/search/index', (route) => route.fulfill({ json: {
    state: 'running', total: 40, indexed: 10, skipped: 2, complete: false,
  } }));
  await page.route('**/api/v3/events/*/similar*', (route) => route.fulfill({ json: { citations: [car], backend: 'mariadb' } }));
  await page.route('**/api/v3/search?*', (route) => {
    asked.push(new URL(route.request().url()).search);
    return route.fulfill({ json: {
      answer: `One person came [event ${FIRST}].`, count: null, citations: [person, car], backend: 'mariadb',
      approximate_count: { count: 2, ignored: ['door'], indexing: true },
    } });
  });
  return asked;
}

test.describe('Event search', () => {
  test.skip(seededOnly.condition, seededOnly.reason);
  test.describe.configure({ mode: 'parallel' });

  for (const skin of SKINS) {
    test(`${skin}: finds events by description, narrows them and plays one @flow:search.find-and-play @skin:${skin} @route:events.search`, async ({ loggedInPage: page }) => {
      const asked = await withSearch(page);
      await gotoSkin(page, '/events/search', skin);

      await page.getByRole('searchbox', { name: 'What are you looking for?' }).fill('person at the door');
      await page.keyboard.press('Enter');
      const results = page.getByRole('list', { name: 'Search results' });
      await expect(results.getByRole('listitem')).toHaveCount(2);
      await expect(results.getByRole('listitem').first()).toContainText(SEED.monitors.names[SEED.monitors.frontDoor]);
      const answer = page.getByRole('region', { name: 'Answer' });
      await expect(answer.getByRole('link', { name: `Event ${FIRST}` })).toBeVisible();
      await expect(answer).toContainText('About 2 events');
      await expect(answer).toContainText('This number leaves out: door');
      await expect(page.getByText('Still indexing older events: 10 of 40 done.')).toBeVisible();

      const axe = new AxeBuilder({ page }).include('#root').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
      // Classic keeps ZoneMinder's own colours (a11y-baseline.json).
      if (skin === 'classic') axe.disableRules(['color-contrast']);
      const { violations } = await axe.analyze();
      expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

      await page.getByRole('button', { name: 'Filters' }).click();
      await page.getByRole('combobox', { name: 'Monitor' }).selectOption({ label: SEED.monitors.names[SEED.monitors.frontDoor] });
      await page.getByRole('button', { name: 'Person', exact: true }).click();
      await page.getByRole('button', { name: 'Apply filters' }).click();
      await expect(page).toHaveURL(new RegExp(`monitor_id=${SEED.monitors.frontDoor}&class=person`));
      await expect.poll(() => asked.at(-1)).toContain(`monitor_id=${SEED.monitors.frontDoor}&class=person`);

      // The address alone brings the same search back.
      await page.reload();
      await expect(page.getByRole('button', { name: 'Remove filter: person' })).toBeVisible();
      await expect(results.getByRole('listitem')).toHaveCount(2);

      await results.getByRole('link', { name: `More like this: event ${FIRST}` }).click();
      await expect(page.getByText(`Events like event ${FIRST}`)).toBeVisible();
      await expect(results.getByRole('listitem')).toHaveCount(1);

      await results.getByRole('link', { name: new RegExp(`^Play event ${SECOND}`) }).click();
      await expect(page).toHaveURL(new RegExp(`/events/${SECOND}\\?at=\\d+$`));
    });
  }
});
