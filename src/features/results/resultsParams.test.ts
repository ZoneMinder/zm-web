import { describe, expect, it } from 'vitest';
import { cleanPlate, parseResultsParams, toResultQuery } from './resultsParams';

describe('parseResultsParams', () => {
  it('keeps the filters of the kind that is open', () => {
    const all = { monitor_id: '2', from: '2026-08-21T08:00', to: '2026-08-21T09:00', watchlisted: true, over_limit: 'true', rating: 'urgent,odd,unusual', page: '3' };
    const shared = { monitor_id: 2, from: '2026-08-21T08:00', to: '2026-08-21T09:00', page: 3 };
    expect(parseResultsParams(all)).toEqual({ ...shared, watchlisted: true });
    expect(parseResultsParams({ ...all, kind: 'speeds' })).toEqual({ ...shared, kind: 'speeds', over_limit: true });
    expect(parseResultsParams({ ...all, kind: 'faces' })).toEqual({ ...shared, kind: 'faces' });
    expect(parseResultsParams({ ...all, kind: 'reviews' })).toEqual({ ...shared, kind: 'reviews', rating: 'unusual,urgent' });
  });

  it('drops what it cannot use, and never keeps a plate or a name', () => {
    expect(parseResultsParams({
      kind: 'cars', monitor_id: 'x', from: 'noon', watchlisted: 'no', page: '1', plate: '1AB2CD', name: 'Ada', q: '1AB2CD',
    })).toEqual({});
  });
});

describe('toResultQuery', () => {
  it('reads the times on the server\'s clock and asks for one page', () => {
    expect(toResultQuery({ from: '2026-08-21T08:00', monitor_id: 2 }, 'Australia/Brisbane'))
      .toEqual({ page: 1, page_size: 50, monitor_id: 2, start_time: '2026-08-20T22:00:00Z' });
  });

  it('includes the whole last minute', () => {
    expect(toResultQuery({ to: '2026-08-21T08:00', page: 2 }, 'UTC'))
      .toEqual({ page: 2, page_size: 50, end_time: '2026-08-21T08:00:59Z' });
  });
});

describe('cleanPlate', () => {
  it('writes a plate the way zm-next does', () => {
    expect(cleanPlate(' 1ab-2cd ')).toBe('1AB2CD');
    expect(cleanPlate('--')).toBe('');
  });
});
