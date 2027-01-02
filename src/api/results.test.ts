import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw/http';
import { server, setupMockServer } from '@/test/msw/server';
import { getResultsStatus, listFaces, listPlates, listReviews, listSpeeds } from './results';

setupMockServer();

const EMPTY = { items: [], total: 0, per_page: 50, current_page: 1, last_page: 1 };

describe('the four lists', () => {
  it('send only the filters that are set', async () => {
    const asked: string[] = [];
    server.use(http.get('/api/v3/:list', ({ request }) => {
      const { pathname, search } = new URL(request.url);
      asked.push(pathname.replace('/api/v3', '') + search);
      return HttpResponse.json(EMPTY);
    }));
    await listPlates({ plate: '1AB', match: 'partial', watchlisted: true, monitor_id: undefined, page: 2 });
    await listSpeeds({ over_limit: true });
    await listFaces({ name: 'Ada' });
    await listReviews({ rating: 'unusual,urgent' });
    expect(asked).toEqual([
      '/plates?plate=1AB&match=partial&watchlisted=true&page=2',
      '/speeds?over_limit=true',
      '/faces?name=Ada',
      '/reviews?rating=unusual%2Curgent',
    ]);
  });
});

describe('getResultsStatus', () => {
  const answer = (error_message: string, status: number) => server.use(
    http.get('/api/v3/events/0/results', () => HttpResponse.json({ error_message }, { status })),
  );

  it('is on when the server looks for event 0 and does not find it', async () => {
    answer('EVENT not found', 404);
    expect(await getResultsStatus()).toBe(true);
  });

  it('is off on a zm-api without the route', async () => {
    answer('No route for GET /api/v3/events/0/results', 404);
    expect(await getResultsStatus()).toBe(false);
  });

  it('is off when something in front of zm-api answers 404', async () => {
    server.use(http.get('/api/v3/events/0/results', () => new HttpResponse('<html>', { status: 404 })));
    expect(await getResultsStatus()).toBe(false);
  });

  it('fails when it cannot tell', async () => {
    answer('internal server error', 500);
    await expect(getResultsStatus()).rejects.toMatchObject({ status: 500 });
  });
});
