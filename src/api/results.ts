import type { PaginatedResponse } from '@/types';
import { apiGet, ApiClientError } from './client';

/**
 * What zm-next's analysis found: number plates, vehicle speeds, recognised
 * faces and written reviews. Newer than zm-api 3.0.0-alpha.4.
 * Plates and names are personal data. zm-api marks every answer `no-store`,
 * so neither they nor the address they were asked at reach the disk.
 */

interface Result {
  id: number;
  /** Null when nothing was recording. */
  event_id?: number | null;
  monitor_id: number;
  /** For a plate or a face, when it was last seen. */
  occurred_at: string;
}

export interface PlatePass extends Result {
  first_seen_at: string;
  /** Null when it could not be read. */
  plate?: string | null;
  result: 'confident' | 'doubtful' | 'unreadable';
  /** 0 to 1. */
  confidence: number;
  /** `left`, `right`, `towards`, `away` or `still`, as the camera sees it. */
  direction: string;
  label: string;
  watchlisted: boolean;
}

export interface VehicleSpeed extends Result {
  kmh: number;
  /** The speed is `kmh`, give or take this much. */
  margin_kmh: number;
  /** `forward` or `reverse` along the calibrated road. */
  direction: string;
  label: string;
  /** Both null when the monitor has no limit. */
  limit_kmh?: number | null;
  /** Over by more than the margin. */
  over_limit?: boolean | null;
}

export interface FaceSighting extends Result {
  first_seen_at: string;
  name: string;
  /** Up to 1. */
  similarity: number;
}

export type ReviewRating = 'normal' | 'unusual' | 'urgent';

export interface EventReview extends Result {
  kind: 'description' | 'review';
  /** Null when the model gave none, and for every description. */
  rating?: ReviewRating | null;
  /** A model wrote this and can repeat words from the picture: plain text only. */
  summary: string;
  model: string;
}

/** One event's results, oldest first, at most 1000 of each. */
export interface EventResults {
  event_id: number;
  monitor_id: number;
  plates: PlatePass[];
  speeds: VehicleSpeed[];
  faces: FaceSighting[];
  reviews: EventReview[];
}

export interface ResultQuery {
  page?: number;
  page_size?: number;
  monitor_id?: number;
  /** RFC 3339, both included. */
  start_time?: string;
  end_time?: string;
}

/** `exact`: the whole plate. `similar`: one character may be another one. */
export type PlateMatch = 'exact' | 'partial' | 'similar';

export type PlateQuery = ResultQuery & { plate?: string; match?: PlateMatch; watchlisted?: boolean };
export type SpeedQuery = ResultQuery & { over_limit?: boolean };
export type FaceQuery = ResultQuery & { name?: string };
/** `rating`: one or more, with commas. */
export type ReviewQuery = ResultQuery & { rating?: string };

export async function listPlates(query: PlateQuery, signal?: AbortSignal): Promise<PaginatedResponse<PlatePass>> {
  return apiGet('/plates', { ...query }, signal);
}

export async function listSpeeds(query: SpeedQuery, signal?: AbortSignal): Promise<PaginatedResponse<VehicleSpeed>> {
  return apiGet('/speeds', { ...query }, signal);
}

export async function listFaces(query: FaceQuery, signal?: AbortSignal): Promise<PaginatedResponse<FaceSighting>> {
  return apiGet('/faces', { ...query }, signal);
}

export async function listReviews(query: ReviewQuery, signal?: AbortSignal): Promise<PaginatedResponse<EventReview>> {
  return apiGet('/reviews', { ...query }, signal);
}

export async function getEventResults(eventId: number): Promise<EventResults> {
  return apiGet(`/events/${eventId}/results`);
}

/**
 * Whether this zm-api keeps results. Asks about event 0, which never exists:
 * zm-api answers 404 either way, but names the route when that is missing.
 */
export async function getResultsStatus(): Promise<boolean> {
  try {
    await getEventResults(0);
    return true;
  } catch (error) {
    // "HTTP 404" is a 404 with no message, so not from zm-api.
    if (error instanceof ApiClientError && error.isNotFound) return !/^(No route|HTTP) /.test(error.message);
    throw error;
  }
}
