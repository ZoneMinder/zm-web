import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw/http';
import { server, setupMockServer } from '@/test/msw/server';
import { ApiClientError, isBackendUnreachable } from './client';
import { getSearchStatus, searchEvents, similarEvents } from './search';

setupMockServer();

const OFF = { kind: 'SERVICE_UNAVAILABLE_ERROR', error_message: 'service unavailable: event search is disabled', code: null, details: [] };
const HIT = { event_id: 101, ts: 1787302842, score: 0.9, snippet: 'A red van at the gate', url: '/api/v3/events/101' };

describe('searchEvents', () => {
  it('sends the question and its filters, and returns what the server found', async () => {
    let query = '';
    server.use(http.get('/api/v3/search', ({ request }) => {
      query = new URL(request.url).search;
      return HttpResponse.json({ answer: null, count: null, citations: [HIT], backend: 'mariadb' });
    }));
    const outcome = await searchEvents({ q: 'red van', monitor_id: 2, from: 10, to: 20, class: 'car', k: 20 });
    expect(query).toBe('?q=red+van&monitor_id=2&from=10&to=20&class=car&k=20');
    expect(outcome).toEqual({ off: false, answer: null, count: null, citations: [HIT], backend: 'mariadb' });
  });

  it('reports search as off instead of failing, with the reason when there is one', async () => {
    server.use(http.get('/api/v3/search', () => HttpResponse.json(OFF, { status: 503 })));
    expect(await searchEvents({ q: 'van' })).toEqual({ off: true, reason: null });

    server.use(http.get('/api/v3/search', () => HttpResponse.json({ ...OFF, reason: 'MySQL has no VECTOR type' }, { status: 503 })));
    expect(await searchEvents({ q: 'van' })).toEqual({ off: true, reason: 'MySQL has no VECTOR type' });
  });

  it('reads a 200 from a server with no search index as off', async () => {
    server.use(http.get('/api/v3/search', () => HttpResponse.json({ citations: [], backend: 'none', reason: 'no index' })));
    expect(await searchEvents({ q: 'van' })).toEqual({ off: true, reason: 'no index' });
  });

  it('leaves a 503 that zm-api did not write as a failure', async () => {
    server.use(http.get('/api/v3/search', () => new HttpResponse('<html>down</html>', { status: 503 })));
    await expect(searchEvents({ q: 'van' })).rejects.toBeInstanceOf(ApiClientError);
  });

  it('says the search failed, not that the server is gone, on a 500', async () => {
    server.use(http.get('/api/v3/search', () => HttpResponse.json(
      { error_message: 'internal server error: event search failed; the server log says why' }, { status: 500 },
    )));
    const error = await searchEvents({ q: 'van' }).catch((e: unknown) => e);
    expect(String(error)).toMatch(/embedding server/);
    expect(isBackendUnreachable(error)).toBe(false);
  });

  it.each([408, 504])('says the search took too long when the connection was closed on it (%i)', async (status) => {
    server.use(http.get('/api/v3/search', () => new HttpResponse('<html>', { status })));
    const error = await searchEvents({ q: 'van' }).catch((e: unknown) => e);
    expect(String(error)).toMatch(/took too long/);
    expect(isBackendUnreachable(error)).toBe(false);
  });

  it('stops asking when the caller gives up', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(searchEvents({ q: 'van' }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('similarEvents', () => {
  it('asks for the events like one event', async () => {
    let url = '';
    server.use(http.get('/api/v3/events/:id/similar', ({ request }) => {
      url = request.url;
      return HttpResponse.json({ citations: [HIT], backend: 'mariadb' });
    }));
    expect(await similarEvents(7, 20)).toEqual({ off: false, citations: [HIT], backend: 'mariadb' });
    expect(url).toMatch(/\/events\/7\/similar\?k=20$/);
  });
});

describe('getSearchStatus', () => {
  const answer = (body: object, status: number) =>
    server.use(http.get('/api/v3/events/0/similar', () => HttpResponse.json(body, { status })));

  it('is on when the server looks for event 0 and does not find it', async () => {
    answer({ kind: 'EVENT_NOT_FOUND_ERROR', error_message: 'EVENT not found' }, 404);
    expect(await getSearchStatus()).toEqual({ on: true, reason: null });
  });

  it('is off when the server says so', async () => {
    answer({ ...OFF, reason: 'switched off' }, 503);
    expect(await getSearchStatus()).toEqual({ on: false, reason: 'switched off' });
  });

  it('is off on a zm-api without the route', async () => {
    answer({ kind: 'NOT_FOUND_ERROR', error_message: 'No route for GET /api/v3/events/0/similar' }, 404);
    expect(await getSearchStatus()).toEqual({ on: false, reason: null });
  });

  it('fails when it cannot tell', async () => {
    answer({ error_message: 'You may not' }, 403);
    await expect(getSearchStatus()).rejects.toMatchObject({ status: 403 });
  });
});
