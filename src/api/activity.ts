import { apiGet, apiGetBlob, ApiClientError } from './client';
import type { PaginatedResponse } from '@/types';

/**
 * zm-api's audit log: who did what (`GET /audit`). For System Edit only, and
 * nothing here can change or remove an entry.
 *
 * The page calls it the activity log, because ZoneMinder already has an
 * "Audit" page: the report on gaps in the recordings (`api/reports.ts`).
 */

/** `partial`: only some of the servers did it. `unknown`: the client left before the answer. */
export const ACTIVITY_RESULTS = ['success', 'partial', 'denied', 'failed', 'unknown'] as const;
export type ActivityResult = (typeof ACTIVITY_RESULTS)[number];

export interface ActivityChange {
  /** As the API spells it. */
  field: string;
  old?: unknown;
  new?: unknown;
  /** Part of the values, or all of them (both null), was left out. */
  masked: boolean;
}

export interface ActivityEntry {
  id: number;
  time: string;
  /** `user`, `service` or `unknown`. */
  actor: string;
  user_id?: number | null;
  /** The name at the time, or the service's. */
  user_name?: string | null;
  /** `password`, `session`, `link` or `media_token`. */
  credential?: string | null;
  client_ip?: string | null;
  /** `kind.verb`. New ones can appear. */
  action: string;
  object_kind: string;
  object_id?: string | null;
  object_name?: string | null;
  /** One of `ACTIVITY_RESULTS`. */
  result: string;
  status?: number | null;
  changes: ActivityChange[];
  details: Record<string, unknown>;
  server_id?: number | null;
}

export interface ActivityFilter {
  /** An exact user name, or a service's (`zmdc`, `retention`, `audit_log`). */
  user?: string;
  /** A whole action, or the part before the dot. */
  action?: string;
  object_kind?: string;
  object_id?: string;
  result?: ActivityResult;
  client_ip?: string;
  /** RFC 3339, both ends included. */
  start_time?: string;
  end_time?: string;
}

/** Newest first. */
export async function listActivity(
  params: ActivityFilter & { page?: number; page_size?: number },
): Promise<PaginatedResponse<ActivityEntry>> {
  return apiGet<PaginatedResponse<ActivityEntry>>('/audit', { ...params });
}

/** Whether this zm-api keeps an audit log. Older ones have no such route. */
export async function hasActivityLog(): Promise<boolean> {
  try {
    // No entry is this old, so the database counts nothing.
    await listActivity({ page_size: 1, end_time: '1970-01-01T00:00:00Z' });
    return true;
  } catch (error) {
    if (error instanceof ApiClientError && error.isNotFound) return false;
    throw error;
  }
}

/** Every matching entry as CSV, not only a page. */
export async function exportActivity(filter: ActivityFilter): Promise<{ blob: Blob; filename: string | null }> {
  return apiGetBlob('/audit/export', { ...filter });
}
