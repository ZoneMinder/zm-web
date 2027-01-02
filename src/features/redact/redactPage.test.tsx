/**
 * Redacted copies of an event (`/events/$eventId/redact`) and the way in from
 * the event page, through the real router.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import type { RedactionJob, RedactionPreview, RedactionRequest } from '@/api/redactions';
import { useAuthStore } from '@/stores/auth';
import { renderRoute, type RenderRouteOptions } from '@/test/renderRoute';
import { db, server, setupMockServer } from '@/test/msw/server';

setupMockServer();

const IN_A_WEEK = new Date(Date.now() + 7 * 86_400_000).toISOString();
const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString();

const job = (over: Partial<RedactionJob>): RedactionJob => ({
  id: 1, kind: 'redact', event_id: 101, monitor_id: 1, status: 'queued', created_by: 1, created_at: '2026-12-30T08:00:00Z',
  params: { cover: ['people'], style: 'solid', sound: false, requested_by: 'admin' }, ...over,
});
const finished = (over: Partial<RedactionJob> = {}, kept: { number: number; shown: number }[] = []) => job({
  status: 'done', expires_at: IN_A_WEEK, output: 'redacted.mp4',
  result: { bytes: 33_266_306, seconds: 14.2, sound: false, kept }, ...over,
});
const previewJob = (over: Partial<RedactionJob> = {}) => job({
  id: 3, kind: 'redact_preview', status: 'done', expires_at: IN_A_WEEK, params: { requested_by: 'admin' }, ...over,
});
const FOUND: RedactionPreview = {
  seconds: 14.2,
  frames: [
    { name: 'frame-1.jpg', seconds: 1.9, width: 1600, height: 900, tracks: [{ number: 1, box: [10, 20, 5, 30] }, { number: 2, box: [50, 20, 5, 30] }] },
    { name: 'frame-2.jpg', seconds: 8.2, width: 1600, height: 900, tracks: [{ number: 2, box: [60, 20, 5, 30] }] },
  ],
  tracks: [
    { number: 1, kind: 'person', from_seconds: 0, to_seconds: 4.2, frames: ['frame-1.jpg'] },
    { number: 2, kind: 'person', from_seconds: 1, to_seconds: 9, frames: ['frame-1.jpg', 'frame-2.jpg'] },
    { number: 3, kind: 'vehicle', from_seconds: 12, to_seconds: 13, frames: [] },
  ],
};

let jobs: RedactionJob[];
let asked: { method: string; path: string; body?: unknown }[];
let tokens: number;

/** A zm-api that makes redacted copies, with these jobs. */
function serverHas(list: RedactionJob[] = [], found: RedactionPreview = FOUND) {
  jobs = list;
  const add = (kind: string, params: RedactionJob['params']) => {
    const added = job({ id: Math.max(0, ...jobs.map((j) => j.id)) + 1, kind, params: { ...params, requested_by: 'admin' } });
    jobs = [added, ...jobs];
    return HttpResponse.json(added, { status: 202 });
  };
  const missing = () => HttpResponse.json({ error_message: 'FILE not found' }, { status: 404 });
  server.use(
    http.get('/api/v3/jobs', () => HttpResponse.json(jobs)),
    http.post('/api/v3/auth/media-token', () => HttpResponse.json({ token: `media-${++tokens}`, expires_at: 1_800_000_000 })),
    http.post('/api/v3/events/101/redactions/preview', () => { asked.push({ method: 'POST', path: 'preview' }); return add('redact_preview', {}); }),
    http.post('/api/v3/events/101/redactions', async ({ request }) => {
      const body = await request.json() as RedactionRequest;
      asked.push({ method: 'POST', path: '', body });
      return add('redact', body);
    }),
    http.get('/api/v3/events/:id/redactions/:job/preview', () => HttpResponse.json(found)),
    http.get('/api/v3/events/:id/redactions/:job', ({ params }) => {
      const one = jobs.find((j) => j.id === Number(params.job));
      return one ? HttpResponse.json(one) : missing();
    }),
    http.delete('/api/v3/events/:id/redactions/:job', ({ params }) => {
      asked.push({ method: 'DELETE', path: String(params.job) });
      jobs = jobs.filter((j) => j.id !== Number(params.job));
      return new HttpResponse(null, { status: 204 });
    }),
  );
}
const refuses = (path: string, status: number, error_message: string) => server.use(
  http.post(`/api/v3/events/101/redactions${path}`, () => HttpResponse.json({ error_message }, { status })),
);

const open = (options?: RenderRouteOptions) => renderRoute('/events/101/redact', options);
const make = () => screen.findByRole('button', { name: 'Make the copy' });
const copies = async () => within(await screen.findByRole('list', { name: 'Copies' })).getAllByRole('listitem', { name: /^Copy \d+$/ });

beforeEach(() => { asked = []; tokens = 0; });

describe('the way in from the event', () => {
  const link = () => screen.findByRole('link', { name: 'Make a redacted copy' });

  it('is there for whoever may view events', async () => {
    serverHas();
    renderRoute('/events/101', { perms: { events: 'View', system: 'None' } });
    expect(await link()).toHaveAttribute('href', '/events/101/redact');
  });

  it('is not there when the server has no such route', async () => {
    renderRoute('/events/101');
    await screen.findByRole('link', { name: 'Frames' });
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Make a redacted copy' })).toBeNull());
  });

  it('says so at the address itself', async () => {
    open();
    expect(await screen.findByRole('heading', { name: 'This server can\'t make redacted copies' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make the copy' })).toBeNull();
  });

  it('is not for someone who may not view events', async () => {
    serverHas();
    open({ perms: { events: 'None' } });
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument();
  });
});

describe('asking for a copy', () => {
  it('covers people and number plates in black, without sound, unless told otherwise', async () => {
    serverHas();
    open();
    await userEvent.click(await make());
    await waitFor(() => expect(asked).toEqual([
      { method: 'POST', path: '', body: { cover: ['people', 'plates'], style: 'solid', sound: false } },
    ]));
    const [copy] = await copies();
    expect(copy).toHaveTextContent('Waiting for its turn');
    expect(copy).toHaveTextContent('People, Number plates');
  });

  it('takes other choices, with the keyboard', async () => {
    serverHas();
    const user = userEvent.setup();
    open();
    (await screen.findByRole('checkbox', { name: 'People' })).focus();
    await user.keyboard(' ');
    await user.tab();
    await user.keyboard(' ');
    await user.selectOptions(screen.getByRole('combobox', { name: 'How to cover it' }), 'Large blocks');
    await user.click(screen.getByRole('checkbox', { name: 'Keep the sound' }));
    await user.click(await make());
    await waitFor(() => expect(asked[0]?.body).toEqual({ cover: ['faces', 'plates'], style: 'pixelate', sound: true }));
  });

  it('does not ask for a copy that covers nothing', async () => {
    serverHas();
    open();
    await userEvent.click(await screen.findByRole('checkbox', { name: 'People' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Number plates' }));
    await userEvent.click(await make());
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose at least one thing to cover.');
    expect(asked).toEqual([]);
  });

  it.each([
    [503, 'service unavailable: a redacted copy needs zm-next with zm-redact installed on this server', /zm-next isn't installed on this server/],
    [409, 'the event is still being recorded', /still being recorded/],
    [409, 'you have 4 jobs waiting; wait for one to finish', /too many videos waiting/],
    // One the page doesn't know: the server's own sentence.
    [409, 'the privacy zones can\'t be placed on this turned recording', /^the privacy zones can't be placed on this turned recording$/],
  ])('says in plain words why the server refused: %i, %s', async (status, message, words) => {
    serverHas();
    refuses('', status, message);
    refuses('/preview', status, message);
    open();
    await userEvent.click(await make());
    expect(await screen.findByRole('alert')).toHaveTextContent(words);
    await userEvent.click(screen.getByRole('button', { name: 'Find who is in it' }));
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent(words);
  });

  it('does not offer it while the event is recording', async () => {
    serverHas();
    db.events.find((e) => e.id === 101)!.end_date_time = null;
    open();
    expect(await screen.findByText(/still being recorded/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make the copy' })).toBeNull();
  });
});

describe('an event that was deleted', () => {
  /** zm-api deletes the copies with it, and then every address of theirs answers 404. */
  const eventIsGone = () => {
    const missing = () => HttpResponse.json({ error_message: 'EVENT not found' }, { status: 404 });
    server.use(
      http.get('/api/v3/events/101', missing),
      http.post('/api/v3/events/101/redactions', missing),
      http.post('/api/v3/events/101/redactions/preview', missing),
      http.get('/api/v3/events/101/redactions/:job', missing),
      http.delete('/api/v3/events/101/redactions/:job', missing),
    );
  };
  const says = async () => {
    expect(await screen.findByRole('heading', { name: 'Event was not found.' })).toBeInTheDocument();
    expect(screen.getByText('It may have been deleted. Its redacted copies are deleted with it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make the copy' })).toBeNull();
  };

  it('is said at once', async () => {
    serverHas();
    eventIsGone();
    open();
    await says();
  });

  it.each([
    ['Make the copy', []],
    ['Find who is in it', []],
    ['Cancel', [job({ id: 5 })]],
  ] as [string, RedactionJob[]][])('is noticed on an open page, by "%s"', async (button, list) => {
    serverHas(list);
    open();
    const press = await screen.findByRole('button', { name: button });
    eventIsGone();
    await userEvent.click(press);
    await says();
  });
});

describe('choosing who stays visible', () => {
  it('finds them, shows the pictures, and sends the numbers', async () => {
    serverHas();
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'Find who is in it' }));
    expect(await screen.findByText('Waiting for its turn. The server makes one video at a time.')).toBeInTheDocument();
    jobs = [previewJob({ id: 1 })];
    await user.click(screen.getByRole('button', { name: 'Refresh' }));

    const first = await screen.findByRole('group', { name: 'At 0:01' });
    expect(within(first).getByRole('img')).toHaveAccessibleName('The recording at 0:01, with numbers 1, 2');
    // zm-api refuses the session's own token in these addresses.
    await waitFor(() => expect(within(first).getByRole('img')).toHaveAttribute('src', expect.stringMatching(/\/events\/101\/redactions\/1\/frames\/frame-1\.jpg\?st=media-1$/)));
    // Only by keyboard from here: a number, then the button.
    expect(screen.queryByText(/right beside somebody you keep/)).not.toBeInTheDocument();
    within(first).getByRole('checkbox', { name: 'Number 2, Person, 0:01 to 0:09' }).focus();
    await user.keyboard(' ');
    // The same number in another picture is the same choice.
    const second = screen.getByRole('group', { name: 'At 0:08' });
    expect(within(second).getByRole('checkbox', { name: /^Number 2,/ })).toBeChecked();
    expect(screen.getByText('Stays visible: 2')).toBeInTheDocument();
    expect(screen.getByText(/right beside somebody you keep/)).toBeInTheDocument();

    await user.click(await make());
    await waitFor(() => expect(asked.at(-1)?.body).toEqual({
      cover: ['people', 'plates'], style: 'solid', sound: false, preview_job_id: 1, keep: [2],
    }));
  });

  it('takes a click on somebody in a picture', async () => {
    serverHas([previewJob()]);
    open();
    const first = await screen.findByRole('group', { name: 'At 0:01' });
    await userEvent.click(within(first).getByTestId('box-1'));
    expect(within(first).getByRole('checkbox', { name: /^Number 1,/ })).toBeChecked();
  });

  it('lists those that are in no picture', async () => {
    serverHas([previewJob()]);
    open();
    const rest = await screen.findByRole('group', { name: 'In no picture' });
    expect(within(rest).getByRole('checkbox', { name: 'Number 3, Vehicle, 0:12 to 0:13' })).toBeInTheDocument();
  });

  it('shows a picture larger, with the same choices', async () => {
    serverHas([previewJob()]);
    const user = userEvent.setup();
    open();
    const first = await screen.findByRole('group', { name: 'At 0:01' });
    await user.click(within(first).getByRole('button', { name: 'Larger' }));
    const dialog = await screen.findByRole('dialog', { name: 'At 0:01' });
    await user.click(within(dialog).getByRole('checkbox', { name: /^Number 1,/ }));
    await user.keyboard('{Escape}');
    expect(within(first).getByRole('checkbox', { name: /^Number 1,/ })).toBeChecked();
  });

  it('says when nobody was found', async () => {
    serverHas([previewJob()], { seconds: 5, frames: [{ ...FOUND.frames[0], tracks: [] }], tracks: [] });
    open();
    expect(await screen.findByText(/found no people or vehicles/)).toBeInTheDocument();
  });

  it('starts again when the pictures have expired', async () => {
    serverHas([previewJob({ expires_at: YESTERDAY })]);
    open();
    expect(await screen.findByRole('button', { name: 'Find who is in it' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'At 0:01' })).toBeNull();
    await userEvent.click(await make());
    await waitFor(() => expect(asked[0]?.body).toEqual({ cover: ['people', 'plates'], style: 'solid', sound: false }));
  });

  it('says why finding them failed, and can try again', async () => {
    serverHas([previewJob({ status: 'failed', error: 'no object detection model is set' })]);
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(/detection model is missing/);
    await userEvent.click(screen.getByRole('button', { name: 'Find who is in it' }));
    await waitFor(() => expect(asked).toEqual([{ method: 'POST', path: 'preview' }]));
  });
});

describe('while it runs', () => {
  it('is there again after leaving the page, with how far it is', async () => {
    serverHas([job({ id: 5, status: 'running', progress: { stage: 'mask', done: 0.764 } })]);
    open();
    const [copy] = await copies();
    expect(within(copy).getByRole('status')).toHaveTextContent('Covering');
    expect(within(copy).getByRole('progressbar', { name: 'Progress of copy 5' })).toHaveAttribute('value', '0.764');
    expect(copy).toHaveTextContent('76%');
  });

  it('becomes finished by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      serverHas([job({ id: 5, status: 'running', progress: { stage: 'scan', done: 0.1 } })]);
      open();
      expect(within((await copies())[0]).getByRole('status')).toHaveTextContent('Looking at the whole recording');
      jobs = [finished({ id: 5 })];
      await act(() => vi.advanceTimersByTimeAsync(4000));
      await waitFor(async () => expect(within((await copies())[0]).getByRole('status')).toHaveTextContent('Ready to be checked'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('can be cancelled', async () => {
    serverHas([job({ id: 5, status: 'running' })]);
    open();
    await userEvent.click(within((await copies())[0]).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(asked).toEqual([{ method: 'DELETE', path: '5' }]));
  });
});

describe('a finished copy', () => {
  it('says that someone must watch it, and when it is deleted', async () => {
    serverHas([finished({ id: 5 })]);
    open();
    const [copy] = await copies();
    expect(copy).toHaveTextContent('Software misses people. Someone must watch this whole copy, from start to end, before you hand it over.');
    expect(copy).toHaveTextContent(/Deleted automatically on /);
    expect(copy).toHaveTextContent('Asked for by admin');
    expect(copy).toHaveTextContent('31.7 MB');
  });

  it('plays only when asked, because the server records every look', async () => {
    serverHas([finished({ id: 5 })]);
    open();
    const [copy] = await copies();
    expect(copy.querySelector('video')).toBeNull();
    await userEvent.click(within(copy).getByRole('button', { name: 'Watch' }));
    await waitFor(() => expect(copy.querySelector('video')).toHaveAttribute('src', expect.stringMatching(/\/events\/101\/redactions\/5\/video\?st=media-1$/)));
  });

  it('goes on at the same place with a new address when the old one has expired', async () => {
    serverHas([finished({ id: 5 })]);
    open();
    const [copy] = await copies();
    await userEvent.click(within(copy).getByRole('button', { name: 'Watch' }));
    await waitFor(() => expect(copy.querySelector('video')).not.toBeNull());
    const video = copy.querySelector('video')!;
    fireEvent.loadedMetadata(video);
    // Neither a renewed session nor a look at the list starts it over.
    act(() => useAuthStore.setState({ accessToken: 'renewed' }));
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(video).toHaveAttribute('src', expect.stringMatching(/st=media-1$/));

    video.currentTime = 42;
    fireEvent.error(video);
    await waitFor(() => expect(copy.querySelector('video')).toHaveAttribute('src', expect.stringMatching(/st=media-2$/)));
    video.currentTime = 0;
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(42);
  });

  it('says so when it can\'t be played', async () => {
    serverHas([finished({ id: 5 })]);
    open();
    const [copy] = await copies();
    await userEvent.click(within(copy).getByRole('button', { name: 'Watch' }));
    await waitFor(() => expect(copy.querySelector('video')).not.toBeNull());
    fireEvent.error(copy.querySelector('video')!);
    expect(await within(copy).findByRole('alert')).toHaveTextContent('This copy can\'t be played here.');
  });

  it('says it again before the download, which waits for a yes', async () => {
    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save(this: HTMLAnchorElement) { saved.push(this.href); });
    serverHas([finished({ id: 5 })]);
    open();
    await userEvent.click(within((await copies())[0]).getByRole('button', { name: 'Download' }));
    const dialog = await screen.findByRole('dialog', { name: 'Before you hand it over' });
    expect(dialog).toHaveTextContent('Software misses people. Someone must watch this whole copy');
    expect(saved).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(saved).toEqual([expect.stringMatching(/\/events\/101\/redactions\/5\/video\?st=media-1$/)]));
    expect(screen.queryByRole('dialog')).toBeNull();
    click.mockRestore();
  });

  it('warns when somebody who should show is mostly covered', async () => {
    serverHas([finished({ id: 5 }, [{ number: 1, shown: 1 }, { number: 4, shown: 0.03 }])]);
    open();
    const [copy] = await copies();
    expect(copy).toHaveTextContent('Number 1 stays visible');
    expect(copy).toHaveTextContent('Only 3% of number 4 shows, because others who must be hidden are in the way.');
    expect(copy).not.toHaveTextContent('Only 100%');
  });

  it('is deleted after a yes', async () => {
    serverHas([finished({ id: 5 })]);
    open();
    await userEvent.click(within((await copies())[0]).getByRole('button', { name: 'Delete' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Copies' })).toBeNull());
    expect(asked).toEqual([{ method: 'DELETE', path: '5' }]);
  });

  it('that has expired has nothing to play or save', async () => {
    serverHas([finished({ id: 5, expires_at: YESTERDAY })]);
    open();
    const [copy] = await copies();
    expect(copy).toHaveTextContent(/The video was deleted on /);
    expect(within(copy).queryByRole('button', { name: /Watch|Download/ })).toBeNull();
    expect(within(copy).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('that failed says why', async () => {
    serverHas([job({ id: 5, status: 'failed', error: 'nothing to cover was found in the recording, so there is no copy' })]);
    open();
    const [copy] = await copies();
    expect(within(copy).getByRole('alert')).toHaveTextContent(/Nothing to cover was found/);
  });

  it('of somebody else is not a viewer\'s to delete', async () => {
    serverHas([finished({ id: 5, created_by: 9, params: { cover: ['people'], requested_by: 'sam' } })]);
    open({ perms: { events: 'View' }, claims: { uid: 2, user: 'viewer' } });
    const [copy] = await copies();
    expect(copy).toHaveTextContent('Asked for by sam');
    expect(within(copy).getByRole('button', { name: 'Watch' })).toBeInTheDocument();
    expect(within(copy).queryByRole('button', { name: 'Delete' })).toBeNull();
  });
});
