import { describe, expect, it } from 'vitest';
import { parseSearchPageParams, splitClasses, toggleClass, toSearchQuery } from './searchParams';

describe('parseSearchPageParams', () => {
  it('reads a shared link', () => {
    expect(parseSearchPageParams({
      q: ' red van ', monitor_id: '2', from: '2026-12-29T14:00', to: '2026-12-29T16:00', class: 'Car, person,car',
    })).toEqual({ q: 'red van', monitor_id: 2, from: '2026-12-29T14:00', to: '2026-12-29T16:00', class: 'car,person' });
  });

  it('keeps a question that is only a number', () => {
    expect(parseSearchPageParams({ q: 911 })).toEqual({ q: '911' });
  });

  it('drops what it cannot use', () => {
    expect(parseSearchPageParams({ q: '  ', monitor_id: 'x', from: 'noon', to: 5, class: ' , ', like: '-1' })).toEqual({});
  });

  it('cuts a question at the length zm-api accepts', () => {
    expect(parseSearchPageParams({ q: 'a'.repeat(600) }).q).toHaveLength(512);
  });

  it('takes "more like this" on its own: the server filters it by nothing', () => {
    expect(parseSearchPageParams({ like: '512', q: 'van', monitor_id: 2 })).toEqual({ like: 512 });
  });
});

describe('toSearchQuery', () => {
  it('reads the dates as the server\'s wall clock, where the results are shown', () => {
    const params = { q: 'van', from: '2026-12-29T14:00', to: '2026-12-29T16:00' };
    expect(toSearchQuery(params, 'Australia/Brisbane')).toEqual({
      q: 'van',
      from: Date.parse('2026-12-29T04:00:00Z') / 1000,
      to: Date.parse('2026-12-29T06:00:00Z') / 1000,
    });
  });
});

describe('object labels', () => {
  it('splits a list the way zm-api does', () => {
    expect(splitClasses('Person, car ,person,')).toEqual(['person', 'car']);
    expect(splitClasses(undefined)).toEqual([]);
  });
  it('adds a label, and takes it out again', () => {
    expect(toggleClass('', 'car')).toBe('car');
    expect(toggleClass('person', 'car')).toBe('person, car');
    expect(toggleClass('Person, car', 'person')).toBe('car');
  });
});
