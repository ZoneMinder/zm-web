import { API_BASE } from '@/api/base';
import { apiDelete, apiGet, ApiClientError, apiPost } from './client';
import { listMediaJobs, type MediaJob } from './eventVideos';

/**
 * Redacted copies: a new video of an event with people, faces, plates or
 * vehicles covered. Newer than zm-api 3.0.0-alpha.4. A preview and a copy are
 * both media jobs, so the server remembers them when the page is closed.
 */

export type Cover = 'people' | 'faces' | 'plates' | 'vehicles';
export type CoverStyle = 'solid' | 'pixelate';

export interface RedactionRequest {
  cover: Cover[];
  /** Numbers from the preview in `preview_job_id` to leave visible. */
  keep?: number[];
  preview_job_id?: number | null;
  style?: CoverStyle;
  sound?: boolean;
}

export interface RedactionProgress {
  /** `prepare`, `scan`, `preview`, `mask`, `write` or `verify`. */
  stage: string;
  /** Of the whole job, 0 to 1. */
  done: number;
}

export interface RedactionKept {
  number: number;
  /** How much of it shows, 0 to 1. Low when others who must be hidden are in the way. */
  shown: number;
}

export interface RedactionResult {
  bytes: number;
  seconds: number;
  /** Whether the copy has sound. */
  sound: boolean;
  kept?: RedactionKept[];
}

export interface RedactionJob extends MediaJob {
  /** `redact_preview` or `redact`. */
  kind: string;
  params: Partial<RedactionRequest> & { requested_by?: string };
  /** Only while it runs. */
  progress?: RedactionProgress | null;
  /** Only for a finished copy. */
  result?: RedactionResult | null;
  /** When the files are deleted. The job itself stays. */
  expires_at?: string | null;
}

/** One unbroken sighting: the same person can have several numbers. */
export interface RedactionTrack {
  number: number;
  /** `person`, `vehicle` or `cycle`. */
  kind: string;
  from_seconds: number;
  to_seconds: number;
  /** The names of the pictures that show it. */
  frames: string[];
}

export interface RedactionFrame {
  name: string;
  seconds: number;
  width: number;
  height: number;
  /** `box`: left, top, width and height in percent. */
  tracks: { number: number; box: number[] }[];
}

export interface RedactionPreview {
  seconds: number;
  frames: RedactionFrame[];
  tracks: RedactionTrack[];
}

/**
 * This server has no zm-next to make copies with. Not an `ApiClientError`: any
 * 503 of those raises the "Cannot reach the server" banner, and this server is
 * fine.
 */
export class NoZmNextError extends Error {
  name = 'NoZmNextError';
}

/** The status alone does not say it: a 503 can also be a proxy or an old database. */
function whyNot(error: unknown): never {
  if (error instanceof ApiClientError && error.status === 503 && /zm-redact|zm-next/.test(error.message)) {
    throw new NoZmNextError(error.message);
  }
  throw error;
}

const path = (eventId: number, rest = '') => `/events/${eventId}/redactions${rest}`;

/** The event's previews and copies, newest first. */
export async function listRedactions(eventId: number): Promise<RedactionJob[]> {
  const jobs = await listMediaJobs({ event_id: eventId });
  return jobs
    .filter((job) => job.kind === 'redact' || job.kind === 'redact_preview')
    .sort((a, b) => b.id - a.id);
}

/** Queue a look at the whole recording that numbers who is in it. */
export async function createRedactionPreview(eventId: number): Promise<RedactionJob> {
  return apiPost<undefined, RedactionJob>(path(eventId, '/preview')).catch(whyNot);
}

export async function createRedaction(eventId: number, req: RedactionRequest): Promise<RedactionJob> {
  return apiPost<RedactionRequest, RedactionJob>(path(eventId), req).catch(whyNot);
}

/** One job, from the server that runs it: only that one knows its progress. */
export async function getRedaction(eventId: number, jobId: number): Promise<RedactionJob> {
  return apiGet(path(eventId, `/${jobId}`));
}

/** Stops a waiting or running job; deletes a finished one with its files. */
export async function deleteRedaction(eventId: number, jobId: number): Promise<void> {
  return apiDelete(path(eventId, `/${jobId}`));
}

export async function getRedactionPreview(eventId: number, jobId: number): Promise<RedactionPreview> {
  return apiGet(path(eventId, `/${jobId}/preview`));
}

/**
 * A token for the two addresses below, good for an hour. It can only read
 * media, and zm-api refuses the session's own token in them (`?token=`).
 */
export async function createMediaToken(): Promise<{ token: string; expires_at: number }> {
  return apiPost('/auth/media-token', { ttl_seconds: 3600 });
}

const withToken = (url: string, token?: string | null) =>
  `${API_BASE}${url}${token ? `?st=${encodeURIComponent(token)}` : ''}`;

export function redactionFrameUrl(eventId: number, jobId: number, name: string, token?: string | null): string {
  return withToken(path(eventId, `/${jobId}/frames/${encodeURIComponent(name)}`), token);
}

export function redactionVideoUrl(eventId: number, jobId: number, token?: string | null): string {
  return withToken(path(eventId, `/${jobId}/video`), token);
}

/**
 * Whether this zm-api makes redacted copies. Asks about job 0, which never
 * exists: zm-api answers 404 either way, but names the route when that is
 * missing. It can't say whether zm-next is installed; asking for a copy does.
 */
export async function getRedactionStatus(): Promise<boolean> {
  try {
    await getRedaction(0, 0);
    return true;
  } catch (error) {
    // "HTTP 404" is a 404 with no message, so not from zm-api.
    if (error instanceof ApiClientError && error.isNotFound) return !/^(No route|HTTP) /.test(error.message);
    throw error;
  }
}
