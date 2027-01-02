import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw/http';
import { server, setupMockServer } from '@/test/msw/server';
import { isBackendUnreachable } from './client';
import {
  createRedaction, createRedactionPreview, getRedactionStatus, listRedactions, redactionFrameUrl, redactionVideoUrl,
} from './redactions';

setupMockServer();

describe('listRedactions', () => {
  it('gives the event\'s redactions, newest first, without its other jobs', async () => {
    const asked: string[] = [];
    server.use(http.get('/api/v3/jobs', ({ request }) => {
      asked.push(new URL(request.url).search);
      return HttpResponse.json([
        { id: 3, kind: 'redact_preview' }, { id: 4, kind: 'video' }, { id: 7, kind: 'redact' },
      ]);
    }));
    expect((await listRedactions(101)).map((job) => job.id)).toEqual([7, 3]);
    expect(asked).toEqual(['?event_id=101']);
  });
});

describe('getRedactionStatus', () => {
  const answer = (error_message: string, status: number) => server.use(
    http.get('/api/v3/events/0/redactions/0', () => HttpResponse.json({ error_message }, { status })),
  );

  it('is on when the server looks for the job and does not find it', async () => {
    answer('FILE not found', 404);
    expect(await getRedactionStatus()).toBe(true);
  });

  it('is off on a zm-api without the route', async () => {
    answer('No route for GET /api/v3/events/0/redactions/0', 404);
    expect(await getRedactionStatus()).toBe(false);
  });

  it('is off when something in front of zm-api answers 404', async () => {
    server.use(http.get('/api/v3/events/0/redactions/0', () => new HttpResponse('<html>', { status: 404 })));
    expect(await getRedactionStatus()).toBe(false);
  });

  it('fails when it cannot tell', async () => {
    answer('internal server error', 500);
    await expect(getRedactionStatus()).rejects.toMatchObject({ status: 500 });
  });
});

describe('a refusal with a 503', () => {
  const ask = { copy: () => createRedaction(101, { cover: ['people'] }), preview: () => createRedactionPreview(101) };
  const refuse = (error_message: string) => server.use(
    http.post('/api/v3/events/101/redactions/preview', () => HttpResponse.json({ error_message }, { status: 503 })),
    http.post('/api/v3/events/101/redactions', () => HttpResponse.json({ error_message }, { status: 503 })),
  );

  it.each(['copy', 'preview'] as const)('is no reason to say that the server is gone when zm-next is missing: %s', async (what) => {
    refuse('service unavailable: a redacted copy needs zm-next with zm-redact installed on this server');
    const error = await ask[what]().catch((e: unknown) => e);
    expect(error).toMatchObject({ name: 'NoZmNextError' });
    expect(isBackendUnreachable(error)).toBe(false);
  });

  it('still is one otherwise', async () => {
    refuse('the database schema is behind');
    expect(isBackendUnreachable(await ask.copy().catch((e: unknown) => e))).toBe(true);
  });
});

describe('the media addresses', () => {
  it('carry a media token, for <img> and <video>', () => {
    expect(redactionFrameUrl(101, 3, 'frame-1.jpg', 'a b')).toMatch(/\/events\/101\/redactions\/3\/frames\/frame-1\.jpg\?st=a%20b$/);
    expect(redactionVideoUrl(101, 7, 't')).toMatch(/\/events\/101\/redactions\/7\/video\?st=t$/);
    expect(redactionVideoUrl(101, 7, null)).toMatch(/\/video$/);
  });
});
