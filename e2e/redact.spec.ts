import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * Redacted copies (`/events/$eventId/redact`). They take zm-next and a
 * recording, and the seeded server has neither, so its redaction routes and
 * its job list are filled in here. Everything else is the real server's.
 */
const EVENT = SEED.events.withFrames[1];
const PAGE = `/events/${EVENT}/redact`;
const PREVIEW = {
  seconds: 14.2,
  frames: [{ name: 'frame-1.jpg', seconds: 1.9, width: 1600, height: 900, tracks: [{ number: 1, box: [10, 20, 8, 40] }, { number: 2, box: [60, 20, 8, 40] }] }],
  tracks: [
    { number: 1, kind: 'person', from_seconds: 0, to_seconds: 4.2, frames: ['frame-1.jpg'] },
    { number: 2, kind: 'person', from_seconds: 1, to_seconds: 9, frames: ['frame-1.jpg'] },
  ],
};

async function withRedaction(page: Page) {
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 7 * 86_400_000).toISOString();
  type Job = { id: number; kind: string; status: string; [key: string]: unknown };
  const server = { jobs: [] as Job[], asked: [] as unknown[], videos: [] as string[] };
  const add = (kind: string, params: object) => {
    server.jobs.unshift({
      id: server.jobs.length + 1, kind, event_id: EVENT, monitor_id: 1, status: 'queued', created_by: 9001, created_at: now,
      params: { ...params, requested_by: 'e2e-admin' },
    });
    return { status: 202, json: server.jobs[0] };
  };
  const still = await page.screenshot({ clip: { x: 0, y: 0, width: 640, height: 360 } });
  const missing = { status: 404, json: { error_message: 'FILE not found' } };
  await page.route('**/api/v3/jobs?*', (route) => route.fulfill({ json: server.jobs }));
  await page.route('**/api/v3/auth/media-token', (route) => route.fulfill({ json: { token: 'media', expires_at: 1_900_000_000 } }));
  await page.route('**/api/v3/events/*/redactions**', (route) => {
    const request = route.request();
    const [id, what] = new URL(request.url()).pathname.split('/redactions')[1].split('/').slice(1);
    if (request.method() === 'POST') {
      if (id === 'preview') return route.fulfill(add('redact_preview', {}));
      server.asked.push(request.postDataJSON());
      return route.fulfill(add('redact', request.postDataJSON() as object));
    }
    const job = server.jobs.find((j) => j.id === Number(id));
    if (!job) return route.fulfill(missing);
    if (request.method() === 'DELETE') {
      server.jobs = server.jobs.filter((j) => j !== job);
      return route.fulfill({ status: 204 });
    }
    if (what === 'preview') return route.fulfill({ json: PREVIEW });
    if (what === 'frames') return route.fulfill({ contentType: 'image/png', body: still });
    if (what === 'video') {
      server.videos.push(request.url());
      return route.fulfill(missing);
    }
    return route.fulfill({ json: job });
  });
  /** What zm-next does with the newest job. */
  const set = (more: object) => Object.assign(server.jobs[0], more);
  return {
    server,
    run: (stage: string, done: number) => set({ status: 'running', progress: { stage, done } }),
    finish: (result?: object) => set({ status: 'done', progress: null, expires_at: later, result }),
  };
}

async function expectNoAxeViolations(page: Page, skin: string) {
  // Playwright's Firefox crashes in axe's `label` rule once a checkbox here has had the focus.
  // a11y.spec.ts runs axe in Chromium only as well.
  if (page.context().browser()?.browserType().name() === 'firefox') return;
  const axe = new AxeBuilder({ page }).include('#root').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  // Classic keeps ZoneMinder's own colours (a11y-baseline.json).
  if (skin === 'classic') axe.disableRules(['color-contrast']);
  const { violations } = await axe.analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
}

/** The page asks about a waiting job every 6 seconds. */
const POLLED = { timeout: 15_000 };

test.describe('Redacted copies', () => {
  test.skip(seededOnly.condition, seededOnly.reason);
  test.describe.configure({ mode: 'parallel' });

  for (const skin of SKINS) {
    test(`${skin}: covers everybody but the one who asked @flow:redact.make-copy @skin:${skin} @route:events.redact`, async ({ loggedInPage: page }) => {
      const { server, run, finish } = await withRedaction(page);
      await gotoSkin(page, PAGE, skin);
      await page.getByRole('button', { name: 'Find who is in it' }).click();
      await expect(page.getByText('Waiting for its turn.')).toBeVisible();
      finish();
      const still = page.getByRole('group', { name: 'At 0:01' });
      await expect(still.getByRole('img')).toBeVisible(POLLED);

      // One with the keyboard, and the other with a click on the picture and back.
      await still.getByRole('checkbox', { name: 'Number 2, Person, 0:01 to 0:09' }).focus();
      await page.keyboard.press('Space');
      await still.getByTestId('box-1').click();
      await expect(page.getByText('Stays visible: 1, 2')).toBeVisible();
      await still.getByTestId('box-1').click();
      await expect(page.getByText('Stays visible: 2')).toBeVisible();
      await expectNoAxeViolations(page, skin);

      await page.getByRole('button', { name: 'Make the copy' }).click();
      const copy = page.getByRole('listitem', { name: 'Copy 2' });
      await expect(copy).toBeVisible();
      expect(server.asked).toEqual([{ cover: ['people', 'plates'], style: 'solid', sound: false, preview_job_id: 1, keep: [2] }]);

      // Away and back: the job is still there.
      run('write', 0.76);
      await gotoSkin(page, '/', skin);
      await gotoSkin(page, PAGE, skin);
      await expect(copy.getByRole('progressbar')).toHaveAttribute('value', '0.76');
      finish({ bytes: 33_266_306, seconds: 14.2, sound: false, kept: [{ number: 2, shown: 0.03 }] });
      await expect(copy).toContainText('Only 3% of number 2 shows', POLLED);
      await expect(copy).toContainText('Software misses people.');
      await expect(copy).toContainText('Deleted automatically on');
      await expectNoAxeViolations(page, skin);

      // The server records every look, so nothing asks for the video before the person does.
      expect(server.videos).toEqual([]);
      await copy.getByRole('button', { name: 'Download' }).click();
      await expect(page.getByRole('dialog', { name: 'Before you hand it over' })).toContainText('Someone must watch this whole copy');
      await page.keyboard.press('Escape');
      expect(server.videos).toEqual([]);
      await copy.getByRole('button', { name: 'Watch' }).click();
      await expect.poll(() => server.videos[0]).toMatch(/\/redactions\/2\/video\?st=media$/);

      await copy.getByRole('button', { name: 'Delete' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
      await expect(copy).toHaveCount(0);
    });
  }

  test('modern: the event links to it only when the server can do it @skin:modern @route:events.detail', async ({ loggedInPage: page }) => {
    await withRedaction(page);
    await gotoSkin(page, `/events/${EVENT}`, 'modern');
    await page.getByRole('link', { name: 'Make a redacted copy' }).click();
    await expect(page).toHaveURL(new RegExp(`${PAGE}$`));

    await page.route('**/api/v3/events/0/redactions/0', (route) => route.fulfill({
      status: 404, json: { error_message: 'No route for GET /api/v3/events/0/redactions/0' },
    }));
    await page.goto(PAGE);
    await expect(page.getByRole('heading', { name: 'This server can\'t make redacted copies' })).toBeVisible();
    await page.goto(`/events/${EVENT}`);
    await expect(page.getByRole('link', { name: 'Frames' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Make a redacted copy' })).toHaveCount(0);
  });

  test('modern: the pictures and their numbers fit on a small phone @skin:modern @route:events.redact', async ({ loggedInPage: page }) => {
    const { finish } = await withRedaction(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await gotoSkin(page, PAGE, 'modern');
    await page.getByRole('button', { name: 'Find who is in it' }).click();
    finish();
    const still = page.getByRole('group', { name: 'At 0:01' });
    await still.getByRole('checkbox', { name: /^Number 2,/ }).scrollIntoViewIfNeeded();
    for (const part of [still.getByRole('img'), still.getByTestId('box-2'), still.getByText(/^Number 2,/), still.getByRole('button', { name: 'Larger' })]) {
      const box = (await part.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(360);
    }
    await still.getByRole('button', { name: 'Larger' }).click();
    await expect(page.getByRole('dialog', { name: 'At 0:01' }).getByRole('img')).toBeInViewport({ ratio: 1 });
  });
});
