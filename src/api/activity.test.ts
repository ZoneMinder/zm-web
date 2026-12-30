import { beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw/http';
import { seedAuth } from '@/test/renderRoute';
import { server, setupMockServer } from '@/test/msw/server';
import { exportActivity, hasActivityLog, listActivity } from './activity';

setupMockServer();
beforeEach(() => { seedAuth(); });

const answer = (status: number) => http.get('/api/v3/audit', () => HttpResponse.json({ error_message: 'x' }, { status }));

describe('hasActivityLog', () => {
  it('is true when the route answers, and asks for no rows', async () => {
    let asked = '';
    server.use(http.get('/api/v3/audit', ({ request }) => {
      asked = new URL(request.url).search;
      return HttpResponse.json({ items: [], total: 0, per_page: 1, current_page: 1, last_page: 1 });
    }));
    await expect(hasActivityLog()).resolves.toBe(true);
    expect(asked).toBe('?page_size=1&end_time=1970-01-01T00%3A00%3A00Z');
  });

  it('is false on a zm-api without the route', async () => {
    server.use(answer(404));
    await expect(hasActivityLog()).resolves.toBe(false);
  });

  it('is no answer when the server fails', async () => {
    server.use(answer(500));
    await expect(hasActivityLog()).rejects.toMatchObject({ status: 500 });
  });
});

describe('listActivity', () => {
  it('leaves out filters that are not set', async () => {
    let asked = '';
    server.use(http.get('/api/v3/audit', ({ request }) => {
      asked = new URL(request.url).search;
      return HttpResponse.json({ items: [], total: 0, per_page: 50, current_page: 2, last_page: 1 });
    }));
    await listActivity({ page: 2, page_size: 50, user: 'sam', result: undefined });
    expect(asked).toBe('?page=2&page_size=50&user=sam');
  });
});

describe('exportActivity', () => {
  it('sends the session and the filters, and takes the server\'s file name', async () => {
    let seen: Request | undefined;
    server.use(http.get('/api/v3/audit/export', ({ request }) => {
      seen = request;
      return new HttpResponse('id,time\r\n1,x\r\n', {
        headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="audit-2026-12-30.csv"' },
      });
    }));
    const { blob, filename } = await exportActivity({ result: 'denied' });
    expect(new URL(seen!.url).search).toBe('?result=denied');
    expect(seen!.headers.get('authorization')).toMatch(/^Bearer /);
    expect(filename).toBe('audit-2026-12-30.csv');
    expect(blob.size).toBeGreaterThan(0);
  });

  it('throws what the server says', async () => {
    server.use(http.get('/api/v3/audit/export', () => HttpResponse.json({ error_message: 'bad filter' }, { status: 400 })));
    await expect(exportActivity({})).rejects.toMatchObject({ status: 400, message: 'bad filter' });
  });
});
