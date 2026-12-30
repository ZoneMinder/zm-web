import { apiGet, ApiClientError } from './client';
import i18next from '@/i18n';

/**
 * Event search in plain words (`GET /search`) and "more like this"
 * (`GET /events/{id}/similar`). Off by default in zm-api, so both calls
 * return "off" as an answer: a 503 thrown as an error would raise the
 * "Cannot reach the server" banner over a server that is fine.
 */

/** One event the server found, best match first. */
export interface SearchCitation {
  event_id: number;
  /** The moment the text describes, epoch seconds. */
  ts: number;
  score: number;
  /** The text that matched. */
  snippet: string;
  url: string;
}

/**
 * What the server took from the question ("cars, yesterday"). Newer than
 * zm-api 3.0.0-alpha.4, so optional: either the words to show, or the parts
 * for the page to word.
 */
export type SearchUnderstood = string | {
  /** Ready to show; used before the parts below. */
  text?: string | null;
  /** Epoch seconds, inclusive. */
  from?: number | null;
  to?: number | null;
  classes?: string[] | null;
};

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
  /** Written by a language model, when the server has one. */
  answer?: string | null;
  /** The exact number, for a "how many" question. */
  count?: number | null;
  citations: SearchCitation[];
  backend: string;
  understood?: SearchUnderstood | null;
}

export interface SearchOff {
  off: true;
  /** The server's own words. Newer than zm-api 3.0.0-alpha.4. */
  reason: string | null;
}

export type SearchOutcome = SearchFound | SearchOff;

export interface SearchStatus {
  on: boolean;
  reason: string | null;
}

/**
 * zm-api's 503 for "search is off". A proxy in front answers 503 too when
 * zm-api is down, but not with zm-api's own error message.
 */
function offReason(error: unknown): SearchOff | null {
  if (!(error instanceof ApiClientError) || error.status !== 503) return null;
  if (error.reason == null && !error.message.startsWith('service unavailable:')) return null;
  return { off: true, reason: error.reason ?? null };
}

async function ask(
  endpoint: string,
  params: Record<string, string | number | undefined>,
  signal?: AbortSignal,
): Promise<SearchOutcome> {
  try {
    const body = await apiGet<Omit<SearchFound, 'off'> & { reason?: string | null }>(endpoint, params, signal);
    if (body.backend === 'none') return { off: true, reason: body.reason ?? null };
    return { ...body, off: false };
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

/**
 * Whether search is on. zm-api has no route for that, so this asks for the
 * events like event 0, which never exists. zm-api checks that search is on
 * before it looks for the event, so 503 means off and 404 means on, and no
 * model runs for it.
 */
export async function getSearchStatus(): Promise<SearchStatus> {
  try {
    const outcome = await similarEvents(0, 1);
    return outcome.off ? { on: false, reason: outcome.reason } : { on: true, reason: null };
  } catch (error) {
    if (error instanceof ApiClientError && error.isNotFound) {
      return { on: !error.message.startsWith('No route'), reason: null };
    }
    throw error;
  }
}
