import type { ResultQuery, ReviewRating } from '@/api/results';
import { toRfc3339 } from '@/features/filters/attrs';

export const RESULT_KINDS = ['plates', 'speeds', 'faces', 'reviews'] as const;
export type ResultKind = (typeof RESULT_KINDS)[number];

export const RATINGS: readonly ReviewRating[] = ['normal', 'unusual', 'urgent'];
const PAGE_SIZE = 50;
/** What zm-api accepts at most. */
export const MAX_PLATE = 16;
export const MAX_NAME = 128;

/**
 * What the results page keeps in the address bar. A plate or a name someone
 * searches for is not in here: see `privateSearch.ts`.
 */
export interface ResultsParams {
  /** Plates when absent. */
  kind?: Exclude<ResultKind, 'plates'>;
  monitor_id?: number;
  /** Wall clock in the server's time zone, `YYYY-MM-DDTHH:MM`. */
  from?: string;
  to?: string;
  /** Plates only. */
  watchlisted?: true;
  /** Speeds only. */
  over_limit?: true;
  /** Reviews only: one or more ratings, with commas. */
  rating?: string;
  page?: number;
}

const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function above(least: number, v: unknown): number | undefined {
  const n = Number(v);
  return Number.isInteger(n) && n > least ? n : undefined;
}

function localDateTime(v: unknown): string | undefined {
  return typeof v === 'string' && LOCAL_DATE_TIME.test(v) ? v : undefined;
}

const on = (v: unknown) => (v === true || v === 'true' ? true : undefined);

export function splitRatings(list: string | undefined): ReviewRating[] {
  const given = (list ?? '').split(',');
  return RATINGS.filter((r) => given.includes(r));
}

/** `validateSearch` for `/events/results`: what it cannot use is dropped. */
export function parseResultsParams(search: Record<string, unknown>): ResultsParams {
  const kind = RESULT_KINDS.find((k) => k === search.kind) ?? 'plates';
  const out: ResultsParams = {
    kind: kind === 'plates' ? undefined : kind,
    monitor_id: above(0, search.monitor_id),
    from: localDateTime(search.from),
    to: localDateTime(search.to),
    watchlisted: kind === 'plates' ? on(search.watchlisted) : undefined,
    over_limit: kind === 'speeds' ? on(search.over_limit) : undefined,
    rating: kind === 'reviews' ? splitRatings(String(search.rating ?? '')).join(',') || undefined : undefined,
    page: above(1, search.page),
  };
  for (const k of Object.keys(out) as (keyof ResultsParams)[]) {
    if (out[k] === undefined) delete out[k];
  }
  return out;
}

/** The filters every list shares, as zm-api takes them. */
export function toResultQuery(params: ResultsParams, timeZone?: string): ResultQuery {
  const query: ResultQuery = { page: params.page ?? 1, page_size: PAGE_SIZE };
  if (params.monitor_id) query.monitor_id = params.monitor_id;
  if (params.from) query.start_time = toRfc3339(params.from, timeZone) ?? undefined;
  // The field has no seconds, and "until 08:00" is read with 08:00 in it.
  if (params.to) query.end_time = toRfc3339(`${params.to}:59`, timeZone) ?? undefined;
  return query;
}

/** A plate as zm-next writes them: capital letters and digits only. */
export function cleanPlate(text: string): string {
  return text.replace(/[^a-z0-9]/gi, '').toUpperCase();
}
