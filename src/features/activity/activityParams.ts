import { ACTIVITY_RESULTS, type ActivityFilter, type ActivityResult } from '@/api/activity';
import { toRfc3339 } from '@/features/filters/attrs';
import { localDateTime } from '@/features/search/searchParams';

/** What the activity page keeps in the URL, by zm-api's own names. */
export interface ActivityParams {
  user?: string;
  action?: string;
  object_kind?: string;
  /** A number stays one: the router puts quotes round text that looks like a number. */
  object_id?: string | number;
  result?: ActivityResult;
  client_ip?: string;
  /** Wall clock in the server's time zone, `YYYY-MM-DDTHH:MM`. */
  from?: string;
  to?: string;
  page?: number;
}

export type ActivityFilters = Omit<ActivityParams, 'page'>;

function text(v: unknown): string | undefined {
  return typeof v === 'string' || typeof v === 'number' ? String(v).trim() || undefined : undefined;
}

function result(v: unknown): ActivityResult | undefined {
  return ACTIVITY_RESULTS.find((r) => r === v);
}

/** `validateSearch` for `/activity`: what it cannot use is dropped. */
export function parseActivityParams(search: Record<string, unknown>): ActivityParams {
  const kind = text(search.object_kind);
  // An id means nothing without its kind.
  const objectId = kind && text(search.object_id);
  const page = Number(search.page);
  const out: ActivityParams = {
    user: text(search.user),
    action: text(search.action),
    object_kind: kind,
    object_id: objectId && String(Number(objectId)) === objectId ? Number(objectId) : objectId,
    result: result(search.result),
    client_ip: text(search.client_ip),
    from: localDateTime(search.from),
    to: localDateTime(search.to),
    page: Number.isInteger(page) && page > 1 ? page : undefined,
  };
  for (const k of Object.keys(out) as (keyof ActivityParams)[]) {
    if (out[k] === undefined) delete out[k];
  }
  return out;
}

/** The filters that are set. A kind and an id are one filter, under `object_kind`. */
export function activeFilters(params: ActivityParams): (keyof ActivityFilters)[] {
  return (Object.keys(params) as (keyof ActivityParams)[])
    .filter((k): k is keyof ActivityFilters => k !== 'page' && k !== 'object_id');
}

/** The URL as zm-api's filters. */
export function toActivityQuery(params: ActivityParams, timeZone?: string): ActivityFilter {
  const query: ActivityFilter = {
    user: params.user,
    action: params.action,
    object_kind: params.object_kind,
    object_id: params.object_id?.toString(),
    result: params.result,
    client_ip: params.client_ip,
    start_time: (params.from && toRfc3339(params.from, timeZone)) || undefined,
    end_time: (params.to && toRfc3339(params.to, timeZone)) || undefined,
  };
  for (const k of Object.keys(query) as (keyof ActivityFilter)[]) {
    if (query[k] === undefined) delete query[k];
  }
  return query;
}
