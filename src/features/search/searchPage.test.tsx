/**
 * Event search (`/events/search`) and its entry points, through the real
 * router: what each answer of zm-api's looks like, and what the URL holds.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { delay } from 'msw/utils/delay';
import { renderRoute } from '@/test/renderRoute';
import { db, server, setupMockServer } from '@/test/msw/server';

setupMockServer();

const NOON = Date.parse('2026-08-21T09:05:00Z') / 1000;
const HITS = [
  { event_id: 101, monitor_id: 1, ts: NOON, score: 0.92, snippet: 'A red van stops at the gate.', url: '/api/v3/events/101' },
  { event_id: 102, monitor_id: 2, ts: NOON + 60, score: 0.4, snippet: 'A lorry parks on the drive.', url: '/api/v3/events/102' },
];

/** `GET /search/index` once every older event is in. */
const DONE = { state: 'done', total: 4500, indexed: 4500, skipped: 0, complete: true, back_to: null, started_at: NOON, updated_at: NOON };

let asked: URLSearchParams[];

/** Search is on, and answers every question with `body`. */
function searchOn(body: object = {}) {
  server.use(
    http.get('/api/v3/search/status', () => HttpResponse.json({ enabled: true, backend: 'mariadb' })),
    http.get('/api/v3/search/index', () => HttpResponse.json(DONE)),
    http.get('/api/v3/search', ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json({ answer: null, count: null, citations: HITS, backend: 'mariadb', ...body });
    }),
  );
}

function searchFails(status: number, body: object) {
  searchOn();
  server.use(http.get('/api/v3/search', () => HttpResponse.json(body, { status })));
}

beforeEach(() => { asked = []; });

const results = async () => within(await screen.findByRole('list', { name: 'Search results' })).getAllByRole('listitem');
const box = () => screen.findByRole('searchbox', { name: 'What are you looking for?' });

describe('search page — a question', () => {
  it('asks nothing until there is a question, then searches from the box', async () => {
    searchOn();
    const user = userEvent.setup();
    const { router } = renderRoute('/events/search');
    await user.type(await box(), 'red van{Enter}');
    expect(await results()).toHaveLength(2);
    expect(router.state.location.search).toEqual({ q: 'red van' });
    expect(asked.map(String)).toEqual(['q=red+van&k=20']);
  });

  it('offers an example to try', async () => {
    searchOn();
    renderRoute('/events/search');
    await userEvent.click(await screen.findByRole('button', { name: 'a person at the front door' }));
    await results();
    expect(asked[0].get('q')).toBe('a person at the front door');
  });

  it('shows each result\'s picture, time, monitor and text, and plays it at that moment', async () => {
    searchOn();
    renderRoute('/events/search?q=red%20van');
    const [first] = await results();
    expect(within(first).getByTestId('event-thumb-101')).toBeInTheDocument();
    expect(await within(first).findByText('Front Door')).toBeInTheDocument();
    expect(first).toHaveTextContent('A red van stops at the gate.');
    expect(within(first).getByText('red').tagName).toBe('MARK');
    expect(within(first).getByRole('link', { name: /^Play event 101 from .*2026/ }))
      .toHaveAttribute('href', `/events/101?at=${NOON}`);
  });

  it('names the monitor without loading each event', async () => {
    searchOn();
    let loaded = 0;
    server.use(http.get('/api/v3/events/:id', () => { loaded += 1; return HttpResponse.json(db.events[0]); }));
    renderRoute('/events/search?q=van');
    const [first, second] = await results();
    expect(await within(first).findByText('Front Door')).toBeInTheDocument();
    expect(within(second).getByText('Driveway')).toBeInTheDocument();
    expect(loaded).toBe(0);
  });

  it('says it is still working when the server takes long', async () => {
    searchOn();
    server.use(http.get('/api/v3/search', async () => { await delay('infinite'); }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { unmount } = renderRoute('/events/search?q=van');
      expect(await screen.findByText('Searching…')).toBeInTheDocument();
      await vi.advanceTimersByTimeAsync(6_000);
      expect(await screen.findByText(/^Still searching/)).toBeInTheDocument();
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('search page — filters', () => {
  it('takes them from the address bar, and lets go of them one at a time', async () => {
    searchOn();
    const user = userEvent.setup();
    const { router } = renderRoute('/events/search?q=van&monitor_id=2&class=car,person&from=2026-08-21T08:00');
    await results();
    expect(asked[0].get('monitor_id')).toBe('2');
    expect(asked[0].get('class')).toBe('car,person');
    expect(Number(asked[0].get('from'))).toBeGreaterThan(0);

    await user.click(await screen.findByRole('button', { name: 'Remove filter: Driveway' }));
    await user.click(await screen.findByRole('button', { name: 'Remove filter: car' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ q: 'van', class: 'person', from: '2026-08-21T08:00' }));
    await waitFor(() => expect(asked.at(-1)?.get('class')).toBe('person'));
    expect(asked.at(-1)?.has('monitor_id')).toBe(false);
  });

  it('puts what the filter panel holds in the address bar', async () => {
    searchOn();
    const user = userEvent.setup();
    const { router } = renderRoute('/events/search?q=van');
    await results();
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Monitor' }), 'Front Door');
    await user.click(screen.getByRole('button', { name: 'Car' }));
    await user.type(screen.getByRole('textbox', { name: 'Objects' }), ', forklift');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ q: 'van', monitor_id: 1, class: 'car,forklift' }));
    // The panel is out of the way of the results it changed.
    expect(screen.queryByRole('button', { name: 'Apply filters' })).toBeNull();
  });

  it('reads the dates on the server\'s clock', async () => {
    searchOn();
    server.use(http.get('/api/v3/system/locale', () => HttpResponse.json({ timezone: 'Australia/Brisbane' })));
    renderRoute('/events/search?q=van&from=2026-08-21T08:00&to=2026-08-21T09:30');
    await results();
    expect(asked[0].get('from')).toBe(String(Date.parse('2026-08-20T22:00:00Z') / 1000));
    expect(asked[0].get('to')).toBe(String(Date.parse('2026-08-20T23:30:00Z') / 1000));
  });
});

describe('search page — the answer', () => {
  it('shows it with its events as links, and says a model wrote it', async () => {
    searchOn({ answer: 'One red van came [event 101]. See also [event 555].', count: 3 });
    renderRoute('/events/search?q=how%20many%20red%20vans');
    const answer = within(await screen.findByRole('region', { name: 'Answer' }));
    expect(answer.getByRole('link', { name: 'Event 101' })).toHaveAttribute('href', `/events/101?at=${NOON}`);
    expect(answer.getByText(/\[event 555\]/)).toBeInTheDocument();
    expect(answer.getByText(/A language model wrote this/)).toBeInTheDocument();
  });

  it('gives the exact count of a "how many" question', async () => {
    searchOn({ count: 72, understood: { text: 'cars, yesterday', from: NOON, to: NOON + 86399, classes: ['car'] } });
    renderRoute('/events/search?q=how%20many%20cars%20yesterday');
    expect(await screen.findByText('72 events in total')).toBeInTheDocument();
    expect(screen.getByText('Understood as: cars, yesterday')).toBeInTheDocument();
    expect(screen.queryByText(/leaves out/)).toBeNull();
  });

  it('says a count is not exact, and why', async () => {
    searchOn({ approximate_count: { count: 612, ignored: ['red', 'shiny'], indexing: false } });
    const first = renderRoute('/events/search?q=how%20many%20shiny%20red%20cars');
    expect(await screen.findByText('About 612 events')).toBeInTheDocument();
    expect(screen.getByText('This number leaves out: red, shiny.')).toBeInTheDocument();
    expect(screen.queryByText(/still being indexed/)).toBeNull();
    first.unmount();

    searchOn({ approximate_count: { count: 1, ignored: [], indexing: true } });
    renderRoute('/events/search?q=how%20many%20cars');
    expect(await screen.findByText('About 1 event')).toBeInTheDocument();
    expect(screen.getByText('Older events are still being indexed, so there may be more.')).toBeInTheDocument();
    expect(screen.queryByText(/leaves out/)).toBeNull();
  });

  it("leaves out zm-api's own sentence about the count, which no model wrote", async () => {
    searchOn({
      answer: 'The count for "cars" is 612. This is not exact, because it leaves out what was not understood: "red".',
      approximate_count: { count: 612, ignored: ['red'], indexing: false },
    });
    renderRoute('/events/search?q=how%20many%20red%20cars');
    expect(await screen.findByText('About 612 events')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();
    expect(screen.queryByText(/language model/)).toBeNull();
  });

  it('has no answer box when the server wrote none', async () => {
    searchOn();
    renderRoute('/events/search?q=van');
    await results();
    expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();
  });
});

describe('search page — older events', () => {
  const indexing = (body: object) => {
    searchOn();
    server.use(http.get('/api/v3/search/index', () => HttpResponse.json({ ...DONE, state: 'running', indexed: 383, complete: false, ...body })));
  };

  it('tells an administrator how many are indexed so far', async () => {
    indexing({});
    renderRoute('/events/search');
    expect(await screen.findByText('Still indexing older events: 383 of 4500 done.')).toBeInTheDocument();
  });

  it('says what the indexing waits for', async () => {
    indexing({ state: 'waiting', problem: 'The embedding server does not answer.' });
    renderRoute('/events/search');
    expect(await screen.findByText(/The embedding server does not answer\./)).toBeInTheDocument();
  });

  it('says nothing once they are all in', async () => {
    searchOn();
    renderRoute('/events/search?q=van');
    await results();
    expect(screen.queryByText(/indexing older events/)).toBeNull();
  });

  it('does not ask for a user who may not see the system', async () => {
    indexing({});
    let polled = 0;
    server.use(http.get('/api/v3/search/index', () => { polled += 1; return HttpResponse.json({}, { status: 403 }); }));
    renderRoute('/events/search?q=van', { perms: { system: 'None' } });
    await results();
    expect(polled).toBe(0);
  });
});

describe('search page — when there is nothing to show', () => {
  it('says search is off, why, and how to turn it on, without asking', async () => {
    server.use(http.get('/api/v3/search/status', () => HttpResponse.json(
      { enabled: false, backend: 'none', reason: 'MySQL 8.0 has no VECTOR type.' },
    )));
    renderRoute('/events/search');
    expect(await screen.findByRole('heading', { name: 'Search is switched off' })).toBeInTheDocument();
    expect(screen.getByText('MySQL 8.0 has no VECTOR type.')).toBeInTheDocument();
    expect(screen.getByText('APP_SEARCH__ENABLED=auto')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();
    // Off is an answer, not an outage.
    expect(screen.queryByText(/Cannot reach the server/)).toBeNull();
  });

  it('says so when search goes off between the check and the question', async () => {
    searchFails(503, { error_message: 'service unavailable: off now', reason: 'Off now.' });
    renderRoute('/events/search?q=van');
    expect(await screen.findByRole('heading', { name: 'Search is switched off' })).toBeInTheDocument();
    expect(screen.getByText('Off now.')).toBeInTheDocument();
  });

  it('says when nothing matches, and offers to drop the filters', async () => {
    searchOn({ citations: [] });
    const user = userEvent.setup();
    const { router } = renderRoute('/events/search?q=van&class=car');
    expect(await screen.findByText('No events match.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Search without filters' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ q: 'van' }));
    expect(screen.queryByRole('button', { name: 'Search without filters' })).toBeNull();
  });

  it('says what went wrong and offers another try', async () => {
    searchFails(500, { error_message: 'internal server error: event search failed; the server log says why' });
    const user = userEvent.setup();
    renderRoute('/events/search?q=van');
    expect(await screen.findByText(/The embedding server may not be running/)).toBeInTheDocument();
    searchOn();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await results()).toHaveLength(2);
  });

  it('says when the account may not see events', async () => {
    searchOn();
    renderRoute('/events/search?q=van', { perms: { events: 'None' } });
    expect(await screen.findByText('You do not have permission to view this.')).toBeInTheDocument();
    expect(asked).toEqual([]);
  });
});

describe('more like this', () => {
  const similarOn = (citations: object[]) => {
    searchOn();
    server.use(http.get('/api/v3/events/101/similar', () => HttpResponse.json({ citations, backend: 'mariadb' })));
  };

  it('goes from a result to the events like it, and back to a question', async () => {
    similarOn([HITS[1]]);
    const user = userEvent.setup();
    const { router } = renderRoute('/events/search?q=van');
    const [first] = await results();
    await user.click(within(first).getByRole('link', { name: 'More like this: event 101' }));
    expect(await screen.findByText('Events like event 101')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open event 101' })).toHaveAttribute('href', '/events/101');
    await waitFor(async () => expect(await results()).toHaveLength(1));
    expect(router.state.location.search).toEqual({ like: 101 });
    // zm-api takes no filter here.
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();

    await user.type(await box(), 'dog{Enter}');
    await waitFor(() => expect(router.state.location.search).toEqual({ q: 'dog' }));
  });

  it('says when no event is like it', async () => {
    similarOn([]);
    renderRoute('/events/search?like=101');
    expect(await screen.findByText('No events like this one.')).toBeInTheDocument();
  });
});

describe('entry points', () => {
  it('appear when search is on', async () => {
    searchOn();
    renderRoute('/events/101');
    expect(await screen.findByRole('link', { name: 'More like this' })).toHaveAttribute('href', '/events/search?like=101');
    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('href', '/events/search');
  });

  it.each([
    ['the server says search is off', 200, { enabled: false, backend: 'none', reason: 'Off.' }],
    ['zm-api has no status route', 404, { error_message: 'No route for GET /api/v3/search/status' }],
  ])('stay hidden when %s', async (_when, status, body) => {
    let checked = 0;
    server.use(http.get('/api/v3/search/status', () => {
      checked += 1;
      return HttpResponse.json(body, { status });
    }));
    renderRoute('/events/101');
    await screen.findByRole('link', { name: 'Frames' });
    await waitFor(() => expect(checked).toBe(1));
    expect(screen.queryByRole('link', { name: 'More like this' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Search' })).toBeNull();
  });
});

it('works under the classic skin, which borrows the page', async () => {
  searchOn();
  renderRoute('/events/search?q=van', { skin: 'classic' });
  expect(await results()).toHaveLength(2);
});
