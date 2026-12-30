import type { SearchQuery } from '@/api/search';
import { toRfc3339 } from '@/features/filters/attrs';

/** What zm-api accepts at most (`SearchQueryParams`). */
export const MAX_QUESTION = 512;
export const MAX_CLASSES = 256;

/**
 * Everything the search page keeps in the URL, so a reload, Back and a
 * shared link show the same search.
 */
export interface SearchPageParams {
  /** The question, in plain words. */
  q?: string;
  monitor_id?: number;
  /** Wall clock in the server's time zone, `YYYY-MM-DDTHH:MM`. */
  from?: string;
  to?: string;
  /** Object labels, comma separated. An event must have all of them. */
  class?: string;
  /** "More like this": the event to compare with. Stands alone. */
  like?: number;
}

const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

function id(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function localDateTime(v: unknown): string | undefined {
  return typeof v === 'string' && LOCAL_DATE_TIME.test(v) ? v : undefined;
}

/** `Person, car ,person` → `['person', 'car']`, as zm-api reads the list. */
export function splitClasses(list: string | undefined): string[] {
  return Array.from(new Set((list ?? '').split(',').map((c) => c.trim().toLowerCase()).filter(Boolean)));
}

/** The list with one label added, or taken out when it was there. */
export function toggleClass(list: string, label: string): string {
  const labels = splitClasses(list);
  return (labels.includes(label) ? labels.filter((l) => l !== label) : [...labels, label]).join(', ');
}

/** `validateSearch` for `/events/search`: what it cannot use is dropped. */
export function parseSearchPageParams(search: Record<string, unknown>): SearchPageParams {
  const like = id(search.like);
  if (like) return { like };
  const out: SearchPageParams = {
    // The router reads `?q=911` as a number.
    q: String(search.q ?? '').trim().slice(0, MAX_QUESTION) || undefined,
    monitor_id: id(search.monitor_id),
    from: localDateTime(search.from),
    to: localDateTime(search.to),
    class: splitClasses(String(search.class ?? '').slice(0, MAX_CLASSES)).join(',') || undefined,
  };
  for (const k of Object.keys(out) as (keyof SearchPageParams)[]) {
    if (out[k] === undefined) delete out[k];
  }
  return out;
}

function epochSeconds(local: string | undefined, timeZone?: string): number | undefined {
  const utc = local && toRfc3339(local, timeZone);
  return utc ? Date.parse(utc) / 1000 : undefined;
}

/** The URL as zm-api's query. */
export function toSearchQuery(params: SearchPageParams, timeZone?: string): SearchQuery {
  const query: SearchQuery = {
    q: params.q ?? '',
    monitor_id: params.monitor_id,
    from: epochSeconds(params.from, timeZone),
    to: epochSeconds(params.to, timeZone),
    class: params.class,
  };
  for (const k of Object.keys(query) as (keyof SearchQuery)[]) {
    if (query[k] === undefined) delete query[k];
  }
  return query;
}
