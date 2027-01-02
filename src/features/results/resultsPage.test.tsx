/**
 * Plates, speeds, faces and reviews (`/events/results`), the panel on the
 * event page and the menu entry, through the real router.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { delay } from 'msw/utils/delay';
import { renderRoute } from '@/test/renderRoute';
import { db, server, setupMockServer } from '@/test/msw/server';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { usePrivateSearch } from './privateSearch';

setupMockServer();

const START = Date.parse(db.events.find((e) => e.id === 101)!.start_date_time!);
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString();
const epoch = (seconds: number) => Math.floor(START / 1000) + seconds;

const PLATE = {
  id: 2, event_id: 101, monitor_id: 1, track_id: 11, occurred_at: at(34), first_seen_at: at(30),
  plate: '1AB2CD', result: 'confident', confidence: 0.94, views: 21, plate_px: 118, direction: 'towards', label: 'car', watchlisted: true,
};
const UNREAD = { ...PLATE, id: 3, track_id: 12, plate: null, result: 'unreadable', confidence: 0, label: 'truck', direction: 'left', watchlisted: false };
const DOUBTFUL = { ...PLATE, id: 4, plate: '8XY9ZW', result: 'doubtful', confidence: 0.41, watchlisted: false };
const OVER = {
  id: 1, event_id: 101, monitor_id: 1, track_id: 11, occurred_at: at(32), kmh: 47.3, margin_kmh: 1.6,
  direction: 'forward', label: 'car', length_m: 4.5, distance_m: 18.2, frames: 36, limit_kmh: 40, over_limit: true,
};
const FACE = { id: 1, event_id: 101, monitor_id: 1, occurred_at: at(90), first_seen_at: at(60), name: 'Ada', similarity: 0.81, frames: 2 };
const URGENT = {
  id: 2, event_id: 101, monitor_id: 1, track_id: 7, occurred_at: at(70), kind: 'review', rating: 'urgent',
  summary: 'The person tries the door <b>handle</b> twice.', label: 'person', mode: 'montage', model: 'm', provider: 'local',
};

const page = (items: object[], more: object = {}) => ({ items, total: items.length, per_page: 50, current_page: 1, last_page: 1, ...more });

/** Every list request, as path and query. */
let asked: string[];

/** A zm-api that keeps results, with these rows. */
function serverHas(lists: Partial<Record<'plates' | 'speeds' | 'faces' | 'reviews', object[] | object>> = {}) {
  server.use(
    http.get('/api/v3/events/0/results', () => HttpResponse.json({ error_message: 'EVENT not found' }, { status: 404 })),
    ...(['plates', 'speeds', 'faces', 'reviews'] as const).map((kind) => http.get(`/api/v3/${kind}`, ({ request }) => {
      const { search } = new URL(request.url);
      asked.push(`${kind}${search}`);
      const rows = lists[kind] ?? [];
      return HttpResponse.json(Array.isArray(rows) ? page(rows) : rows);
    })),
  );
}

beforeEach(() => {
  asked = [];
  usePrivateSearch.setState({ plate: null, name: '' });
  useUiStore.setState({ speedUnit: 'kmh' });
});
afterEach(() => { vi.restoreAllMocks(); });

const rows = async (kind: string) => within(await screen.findByRole('table', { name: kind })).getAllByRole('row').slice(1);
const plateBox = () => screen.findByRole('searchbox', { name: 'Number plate' });

describe('plates', () => {
  it('lists each one with what is known about it, and plays its event from when it came into view', async () => {
    serverHas({ plates: [PLATE, UNREAD, DOUBTFUL] });
    renderRoute('/events/results');
    const [first, unread, doubtful] = await rows('Plates');
    expect(first).toHaveTextContent('1AB2CD');
    expect(first).toHaveTextContent('Watchlist');
    expect(first).toHaveTextContent('94% sure');
    expect(first).toHaveTextContent('Car, towards the camera');
    expect(await within(first).findByText('Front Door')).toBeInTheDocument();
    expect(within(first).getByRole('link', { name: /^Play event 101 from .*2026/ })).toHaveAttribute('href', `/events/101?at=${epoch(30)}`);
    expect(unread).toHaveTextContent('Could not be read');
    expect(unread).not.toHaveTextContent('sure');
    expect(doubtful).toHaveTextContent('May be wrong');
    expect(screen.getByText('3 in the list, newest first')).toBeInTheDocument();
  });

  it('opens the event from anywhere on the row', async () => {
    serverHas({ plates: [PLATE] });
    const { router } = renderRoute('/events/results');
    const [row] = await rows('Plates');
    await userEvent.click(within(row).getByText('Car, towards the camera'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/events/101'));
    expect(router.state.location.search).toEqual({ at: epoch(30) });
  });

  it('says so when nothing was recording', async () => {
    serverHas({ plates: [{ ...PLATE, event_id: null }] });
    renderRoute('/events/results');
    const [row] = await rows('Plates');
    expect(row).toHaveTextContent('Nothing was recorded');
    expect(within(row).queryByRole('link')).toBeNull();
  });

  it.each([
    ['Any part', 'partial', 'plate with 1AB2 in it'],
    ['Whole plate', 'exact', 'whole plate 1AB2'],
    ['One wrong character', 'similar', 'plate 1AB2, one character may differ'],
  ])('searches by %s with the keyboard', async (choice, match, chip) => {
    serverHas({ plates: [PLATE] });
    const user = userEvent.setup();
    renderRoute('/events/results?page=3');
    await user.selectOptions(await screen.findByRole('combobox', { name: 'How to compare' }), choice);
    await user.type(await plateBox(), '1ab-2{Enter}');
    await waitFor(() => expect(asked.at(-1)).toBe(`plates?page=1&page_size=50&plate=1AB2&match=${match}`));
    // The search shows above the rows, and goes away from there.
    await user.click(screen.getByRole('button', { name: `Remove filter: ${chip}` }));
    await waitFor(() => expect(asked.at(-1)).toBe('plates?page=1&page_size=50'));
    expect(await plateBox()).toHaveValue('');
  });

  it('says what a plate is made of instead of asking for nonsense', async () => {
    serverHas({ plates: [PLATE] });
    const user = userEvent.setup();
    renderRoute('/events/results');
    await user.type(await plateBox(), '--{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Type letters or digits.');
    await user.type(await plateBox(), '12345678901234567{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('A plate has 16 letters and digits at most.');
    expect(asked).toHaveLength(1);
  });

  it('filters by watchlist, monitor and time', async () => {
    serverHas({ plates: [PLATE] });
    server.use(http.get('/api/v3/system/locale', () => HttpResponse.json({ timezone: 'UTC' })));
    const user = userEvent.setup();
    const { router } = renderRoute('/events/results');
    await user.click(await screen.findByRole('button', { name: 'On the watchlist' }));
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Monitor' }), 'Driveway');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-08-21T08:00' } });
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ watchlisted: true, monitor_id: 2, from: '2026-08-21T08:00' }));
    await waitFor(() => expect(asked.at(-1)).toBe('plates?page=1&page_size=50&monitor_id=2&start_time=2026-08-21T08%3A00%3A00Z&watchlisted=true'));
    expect(screen.queryByRole('button', { name: 'Apply filters' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Remove filter: Driveway' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ watchlisted: true, from: '2026-08-21T08:00' }));
  });

  it('turns pages, and keeps the rows until the next ones are there', async () => {
    serverHas({ plates: page([PLATE], { total: 120, last_page: 3 }) });
    const user = userEvent.setup();
    const { router } = renderRoute('/events/results');
    await rows('Plates');
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    server.use(http.get('/api/v3/plates', async () => { await delay(50); return HttpResponse.json(page([DOUBTFUL], { total: 120, current_page: 2, last_page: 3 })); }));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('1AB2CD')).toBeInTheDocument();
    expect(await screen.findByText('8XY9ZW')).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ page: 2 });
  });
});

describe('a plate or a name someone looks for', () => {
  it('stays out of the address bar, the title and the browser\'s storage', async () => {
    serverHas({ plates: [PLATE], faces: [FACE] });
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    const user = userEvent.setup();
    const { router } = renderRoute('/events/results');
    await user.type(await plateBox(), '1AB2CD{Enter}');
    await waitFor(() => expect(asked.at(-1)).toContain('plate=1AB2CD'));
    await user.click(screen.getByRole('link', { name: 'Faces' }));
    await user.type(await screen.findByRole('searchbox', { name: 'Whole name' }), 'Ada{Enter}');
    await waitFor(() => expect(asked.at(-1)).toBe('faces?page=1&page_size=50&name=Ada'));
    await rows('Faces');

    const kept = JSON.stringify([
      router.state.location, router.history.location, document.title,
      stored.mock.calls, { ...localStorage }, { ...sessionStorage },
    ]);
    expect(kept).not.toMatch(/1AB2CD|Ada/);
    expect(document.title).toMatch(/^Findings/);
    expect(await screen.findByRole('searchbox', { name: 'Whole name' })).toHaveAttribute('autocomplete', 'off');
  });

  it('is still there on the way back from an event, and gone after signing out', async () => {
    serverHas({ plates: [PLATE] });
    const user = userEvent.setup();
    const { router } = renderRoute('/events/results');
    await user.type(await plateBox(), '1AB2CD{Enter}');
    await waitFor(() => expect(asked.at(-1)).toContain('plate=1AB2CD'));
    await user.click(within((await rows('Plates'))[0]).getByRole('link'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/events/101'));
    act(() => router.history.back());
    expect(await plateBox()).toHaveValue('1AB2CD');
    act(() => useAuthStore.getState().clearAuth());
    expect(usePrivateSearch.getState().plate).toBeNull();
  });

  it('asks again for the next account, and shows it nothing of the last one', async () => {
    serverHas({ plates: [PLATE] });
    renderRoute('/events/results');
    await rows('Plates');
    server.use(http.get('/api/v3/plates', () => new Promise<never>(() => {})));
    act(() => useAuthStore.setState((state) => ({ user: { ...state.user!, user: 'someone-else' } })));
    expect(await screen.findByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByText('1AB2CD')).not.toBeInTheDocument();
  });
});

describe('speeds', () => {
  it('shows the margin, marks what is over the limit, and changes the unit', async () => {
    serverHas({ speeds: [OVER, { ...OVER, id: 2, kmh: 31, over_limit: false }, { ...OVER, id: 3, kmh: 60, limit_kmh: null, over_limit: null }] });
    const user = userEvent.setup();
    renderRoute('/events/results?kind=speeds');
    const [over, under, none] = await rows('Speeds');
    expect(over).toHaveTextContent('47.3 ± 1.6 km/h');
    expect(over).toHaveTextContent('Over the limit');
    expect(over).toHaveTextContent('limit 40 km/h');
    expect(over).toHaveTextContent('Car, forwards along the road');
    expect(under).not.toHaveTextContent('Over the limit');
    expect(none).not.toHaveTextContent('limit');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Unit' }), 'mph');
    expect(over).toHaveTextContent('29.4 ± 1.0 mph');
    expect(JSON.parse(localStorage.getItem('zm-ui')!).state.speedUnit).toBe('mph');

    await user.click(screen.getByRole('button', { name: 'Over the limit' }));
    await waitFor(() => expect(asked.at(-1)).toBe('speeds?page=1&page_size=50&over_limit=true'));
  });

  it('follows the browser\'s region until someone chooses', async () => {
    useUiStore.setState({ speedUnit: null });
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-GB');
    serverHas({ speeds: [OVER] });
    renderRoute('/events/results?kind=speeds');
    expect((await rows('Speeds'))[0]).toHaveTextContent('29.4 ± 1.0 mph');
    expect(screen.getByRole('option', { name: 'Automatic (mph)' })).toBeInTheDocument();
  });
});

describe('faces and reviews', () => {
  it('says who was there, and from when until when', async () => {
    serverHas({ faces: [FACE] });
    renderRoute('/events/results?kind=faces');
    const [row] = await rows('Faces');
    expect(row).toHaveTextContent('Ada');
    expect(row).toHaveTextContent('until');
    expect(row).toHaveTextContent('81% alike');
  });

  it('names a rating in words, and shows the text as text', async () => {
    serverHas({ reviews: [URGENT, { ...URGENT, id: 3, rating: 'unusual' }, { ...URGENT, id: 4, rating: null, kind: 'description', summary: 'A quiet street.' }] });
    renderRoute('/events/results?kind=reviews');
    const [urgent, unusual, described] = await rows('Reviews');
    expect(urgent).toHaveTextContent('Urgent');
    expect(urgent.querySelector('svg')).not.toBeNull();
    expect(urgent).toHaveTextContent('tries the door <b>handle</b> twice');
    expect(urgent.querySelector('b')).toBeNull();
    expect(unusual).toHaveTextContent('Unusual');
    expect(described).not.toHaveTextContent(/Urgent|Unusual|Normal/);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Unusual' }));
    await user.click(await screen.findByRole('button', { name: 'Urgent' }));
    await waitFor(() => expect(asked.at(-1)).toBe('reviews?page=1&page_size=50&rating=unusual%2Curgent'));
  });

  it('keeps the monitor and the time from one kind to the next, and nothing else', async () => {
    serverHas();
    renderRoute('/events/results?monitor_id=2&watchlisted=true&page=2');
    expect(await screen.findByRole('link', { name: 'Reviews' })).toHaveAttribute('href', '/events/results?kind=reviews&monitor_id=2');
    expect(screen.getByRole('link', { name: 'Plates' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('when there is nothing to show', () => {
  it.each([
    ['plates', 'No plates yet.'], ['speeds', 'No speeds yet.'], ['faces', 'No faces yet.'], ['reviews', 'No reviews yet.'],
  ])('says there are no %s yet', async (kind, words) => {
    serverHas();
    renderRoute(`/events/results?kind=${kind}`);
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it('offers a looser search, and everything, when no plate matches', async () => {
    serverHas();
    const user = userEvent.setup();
    const { router } = renderRoute('/events/results?watchlisted=true');
    await user.type(await plateBox(), '1AB2CD{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Allow one wrong character' }));
    await waitFor(() => expect(asked.at(-1)).toContain('match=similar'));
    expect(await screen.findByText('Nothing matches.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Allow one wrong character' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show everything' }));
    expect(await screen.findByText('No plates yet.')).toBeInTheDocument();
    expect(router.state.location.search).toEqual({});
  });

  it('goes back to the first page when the list has become shorter', async () => {
    serverHas({ plates: page([], { total: 3, current_page: 9 }) });
    const { router } = renderRoute('/events/results?page=9');
    await userEvent.click(await screen.findByRole('button', { name: 'First page' }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it('says it is still working when the server takes long', async () => {
    serverHas();
    server.use(http.get('/api/v3/plates', async () => { await delay('infinite'); }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { unmount } = renderRoute('/events/results');
      await plateBox();
      await vi.advanceTimersByTimeAsync(6_000);
      expect(await screen.findByText(/^Still loading/)).toBeInTheDocument();
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says when it failed and offers another try', async () => {
    serverHas({ plates: [PLATE] });
    server.use(http.get('/api/v3/plates', () => HttpResponse.json({ error_message: 'no' }, { status: 500 }), { once: true }));
    renderRoute('/events/results');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await rows('Plates')).toHaveLength(1);
  });

  it('says when the account may not see events', async () => {
    serverHas({ plates: [PLATE] });
    renderRoute('/events/results', { perms: { events: 'None' } });
    expect(await screen.findByText('You do not have permission to view this.')).toBeInTheDocument();
    expect(asked).toEqual([]);
  });
});

describe('on an older zm-api', () => {
  it('has no menu entry, asks no event for results, and explains itself at its address', async () => {
    let checked = 0;
    let events = 0;
    server.use(http.get('/api/v3/events/:id/results', ({ params, request }) => {
      if (params.id === '0') checked += 1; else events += 1;
      return HttpResponse.json({ error_message: `No route for GET ${new URL(request.url).pathname}` }, { status: 404 });
    }));
    const first = renderRoute('/events/101');
    await screen.findByRole('link', { name: 'Frames' });
    await waitFor(() => expect(checked).toBe(1));
    expect(screen.queryByRole('link', { name: 'Findings' })).toBeNull();
    expect(events).toBe(0);
    first.unmount();

    renderRoute('/events/results');
    expect(await screen.findByRole('heading', { name: 'This server keeps no findings' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});

describe('the event page', () => {
  const found = (body: object) => {
    serverHas();
    server.use(http.get('/api/v3/events/101/results', () => HttpResponse.json({
      event_id: 101, monitor_id: 1, plates: [], speeds: [], faces: [], reviews: [], ...body,
    })));
  };

  it('shows what was found, and plays from there', async () => {
    found({ plates: [PLATE], speeds: [OVER], faces: [FACE], reviews: [URGENT] });
    renderRoute('/events/101');
    const panel = within(await screen.findByTestId('event-findings'));
    expect(within(panel.getByRole('list', { name: 'Plates' })).getByRole('listitem')).toHaveTextContent('1AB2CD');
    expect(within(panel.getByRole('list', { name: 'Speeds' })).getByRole('listitem')).toHaveTextContent('Over the limit');
    expect(within(panel.getByRole('list', { name: 'Faces' })).getByRole('listitem')).toHaveTextContent('Ada');
    expect(within(panel.getByRole('list', { name: 'Reviews' })).getByRole('listitem')).toHaveTextContent('Urgent');
    await userEvent.click(within(panel.getByRole('list', { name: 'Faces' })).getByRole('button', { name: /^Play from/ }));
    expect(document.querySelector('video')!.currentTime).toBe(60);
    expect(screen.getByRole('link', { name: 'Findings' })).toHaveAttribute('href', '/events/results');
    expect(document.title).not.toMatch(/1AB2CD|Ada/);
  });

  it('shows nothing at all when nothing was found', async () => {
    let answered = 0;
    found({});
    server.use(http.get('/api/v3/events/101/results', () => {
      answered += 1;
      return HttpResponse.json({ event_id: 101, monitor_id: 1, plates: [], speeds: [], faces: [], reviews: [] });
    }));
    renderRoute('/events/101');
    await waitFor(() => expect(answered).toBe(1));
    await screen.findByRole('link', { name: 'Findings' });
    expect(screen.queryByText('Found in this event')).toBeNull();
  });

  it('says so when it could not ask', async () => {
    found({});
    server.use(http.get('/api/v3/events/101/results', () => HttpResponse.json({}, { status: 500 })));
    renderRoute('/events/101');
    expect(await screen.findByText('Found in this event')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

it('works under the classic skin, which borrows the page', async () => {
  serverHas({ plates: [PLATE] });
  renderRoute('/events/results', { skin: 'classic' });
  expect(await rows('Plates')).toHaveLength(1);
});
