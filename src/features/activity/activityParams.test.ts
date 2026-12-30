import { describe, expect, it } from 'vitest';
import { activeFilters, parseActivityParams, toActivityQuery } from './activityParams';

describe('parseActivityParams', () => {
  it('keeps what zm-api can filter on, as text', () => {
    expect(parseActivityParams({
      user: 911, action: 'monitor.update', object_kind: 'monitor', object_id: 4, result: 'denied',
      client_ip: '192.0.2.77', from: '2026-12-30T08:00', to: '2026-12-30T09:00', page: '3',
    })).toEqual({
      user: '911', action: 'monitor.update', object_kind: 'monitor', object_id: 4, result: 'denied',
      client_ip: '192.0.2.77', from: '2026-12-30T08:00', to: '2026-12-30T09:00', page: 3,
    });
  });

  it('keeps an id that is not a number', () => {
    expect(parseActivityParams({ object_kind: 'setting', object_id: 'ZM_TIMEZONE' })).toEqual({ object_kind: 'setting', object_id: 'ZM_TIMEZONE' });
    expect(parseActivityParams({ object_kind: 'x', object_id: '9004/9003' })).toHaveProperty('object_id', '9004/9003');
  });

  it('drops what it cannot use', () => {
    expect(parseActivityParams({
      user: ' ', result: 'maybe', from: 'yesterday', page: 1, other: 'x', object_id: 4,
    })).toEqual({});
    expect(parseActivityParams({ page: -2 })).toEqual({});
  });
});

describe('toActivityQuery', () => {
  it('sends times as instants in the server\'s zone', () => {
    expect(toActivityQuery({ user: 'sam', from: '2026-12-30T08:00', to: '2026-12-30T09:30', page: 3 }, 'Asia/Tokyo')).toEqual({
      user: 'sam', start_time: '2026-12-29T23:00:00Z', end_time: '2026-12-30T00:30:00Z',
    });
  });
});

describe('activeFilters', () => {
  it('counts an object once and the page never', () => {
    expect(activeFilters({ object_kind: 'monitor', object_id: 4, result: 'denied', page: 2 }))
      .toEqual(['object_kind', 'result']);
  });
});
