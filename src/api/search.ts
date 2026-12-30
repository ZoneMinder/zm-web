import { apiGet, ApiClientError } from './client';
import i18next from '@/i18n';

/**
 * Event search in plain words (`GET /search`) and "more like this"
 * (`GET /events/{id}/similar`). Off by default in zm-api, so both calls
 * return "off" as an answer: a 503 thrown as an error would raise the
 * "Cannot reach the server" banner over a server that is fine.
 *
 * The page needs `GET /search/status`, which is newer than zm-api
 * 3.0.0-alpha.4. Without it search counts as off, so nothing here has to
 * read an older server's answers.
 */

/** One event the server found, best match first. */
export interface SearchCitation {
  event_id: number;
  monitor_id: number;
  /** The moment the text describes, epoch seconds. */
  ts: number;
  score: number;
  /** The text that matched. */
  snippet: string;
  url: string;
}

/** The words of the question zm-api read as a time or an object. */
export interface SearchUnderstood {
  /** Ready to show ("cars, yesterday"). */
  text: string;
  /** Epoch seconds, inclusive. */
  from?: number | null;
  to?: number | null;
  classes?: string[];
}

/** A count that leaves out part of the question. */
export interface SearchApproximateCount {
  count: number;
  /** The words it leaves out. */
  ignored: string[];
  /** Older events it would cover are still being indexed. */
  indexing: boolean;
}

export interface SearchQuery {
  q: string;
  monitor_id?: number;
  /** Epoch seconds, inclusive. */
  from?: number;
  to?: number;
  /** Comma list; an event must have all of them. */
  class?: string;
  /** 1 to 50. */
  k?: number;
}

export interface SearchFound {
  off: false;
  /** Written by a language model, when the server has one, or by zm-api to go with `approximate_count`. */
  answer?: string | null;
  /** The exact number, for a "how many" question. Null when only `approximate_count` is known. */
  count?: number | null;
  citations: SearchCitation[];
  backend: string;
  understood?: SearchUnderstood | null;
  approximate_count?: SearchApproximateCount | null;
}

export interface SearchOff {
  off: true;
  /** The server's own words. */
  reason: string;
}

export type SearchOutcome = SearchFound | SearchOff;

export interface SearchStatus {
  on: boolean;
  reason: string | null;
}

/**
 * zm-api's 503 for "search is off". A proxy in front answers 503 too when
 * zm-api is down, but without a `reason`.
 */
function offReason(error: unknown): SearchOff | null {
  if (!(error instanceof ApiClientError) || error.status !== 503) return null;
  return error.reason == null ? null : { off: true, reason: error.reason };
}

async function ask(
  endpoint: string,
  params: Record<string, string | number | undefined>,
  signal?: AbortSignal,
): Promise<SearchOutcome> {
  try {
    return { ...(await apiGet<Omit<SearchFound, 'off'>>(endpoint, params, signal)), off: false };
  } catch (error) {
    const off = offReason(error);
    if (off) return off;
    // zm-api answered, and hides the cause: most often the embedding server
    // it sends the question to is not running.
    if (error instanceof ApiClientError && error.status === 500) {
      throw new Error(
        i18next.t('The search did not finish. The embedding server may not be running. The zm-api log says why.'),
        { cause: error },
      );
    }
    // A proxy in front of zm-api gave up waiting for a slow model.
    if (error instanceof ApiClientError && (error.status === 408 || error.status === 504)) {
      throw new Error(i18next.t('The search took too long, and the server closed the connection.'), { cause: error });
    }
    throw error;
  }
}

export async function searchEvents(query: SearchQuery, signal?: AbortSignal): Promise<SearchOutcome> {
  return ask('/search', { ...query }, signal);
}

/** Events whose text is closest to this event's. */
export async function similarEvents(eventId: number, k?: number, signal?: AbortSignal): Promise<SearchOutcome> {
  return ask(`/events/${eventId}/similar`, { k }, signal);
}

/** Whether search is on. Any signed-in user may ask, and it runs no model. */
export async function getSearchStatus(): Promise<SearchStatus> {
  try {
    const { enabled, reason } = await apiGet<{ enabled: boolean; backend: string; reason?: string }>('/search/status');
    return { on: enabled, reason: reason ?? null };
  } catch (error) {
    if (error instanceof ApiClientError && error.isNotFound) {
      return { on: false, reason: i18next.t('This page needs a newer zm-api.') };
    }
    throw error;
  }
}

/** How far zm-api is with the events recorded before search was on. */
export interface SearchIndexProgress {
  state: 'off' | 'running' | 'waiting' | 'done';
  /** Finished events that have text, and how many of them are indexed. */
  total: number;
  indexed: number;
  complete: boolean;
  /** What it waits for, in the `waiting` state. */
  problem?: string | null;
}

/** Needs the System view permission. */
export async function getSearchIndexProgress(): Promise<SearchIndexProgress> {
  return apiGet<SearchIndexProgress>('/search/index');
}
