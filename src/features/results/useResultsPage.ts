import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { getAllMonitors } from '@/api/monitors';
import {
  listFaces, listPlates, listReviews, listSpeeds,
  type EventReview, type FaceSighting, type PlateMatch, type PlatePass, type VehicleSpeed,
} from '@/api/results';
import { usePerms } from '@/features/auth/usePerms';
import { useServerTimeZoneStatus } from '@/features/config/useDateTimeFormat';
import { useAuthStore } from '@/stores/auth';
import type { PaginatedResponse } from '@/types';
import { usePrivateSearch } from './privateSearch';
import { cleanPlate, parseResultsParams, toResultQuery, type ResultKind, type ResultsParams } from './resultsParams';
import { useResultsStatus } from './useResultsStatus';

export type ResultsFound =
  | { kind: 'plates'; page: PaginatedResponse<PlatePass> }
  | { kind: 'speeds'; page: PaginatedResponse<VehicleSpeed> }
  | { kind: 'faces'; page: PaginatedResponse<FaceSighting> }
  | { kind: 'reviews'; page: PaginatedResponse<EventReview> };

export type SharedFilters = Pick<ResultsParams, 'monitor_id' | 'from' | 'to'>;

/**
 * Plates, speeds, faces and reviews (`/events/results`). The URL holds the
 * kind, the filters and the page. The plate or name searched for stays in
 * memory (`privateSearch.ts`).
 */
export function useResultsPage() {
  const params: ResultsParams = useSearch({ from: '/events/results' });
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuthStore();
  const { can } = usePerms();
  const allowed = can('events', 'View');
  const status = useResultsStatus();
  const { timeZone, settled } = useServerTimeZoneStatus();
  const { plate, name } = usePrivateSearch();

  const kind: ResultKind = params.kind ?? 'plates';
  const { page, ...filters } = params;
  const looksFor = kind === 'plates' ? plate : kind === 'faces' ? name : null;
  const dated = params.from !== undefined || params.to !== undefined;

  // By account, so the next one to sign in here never gets this one's rows.
  const searchKey = ['results', user?.user, filters, looksFor, dated ? timeZone : undefined];
  const results = useQuery({
    queryKey: [...searchKey, page],
    queryFn: async ({ signal }): Promise<ResultsFound> => {
      const query = toResultQuery(params, timeZone);
      switch (kind) {
        case 'plates': return {
          kind,
          page: await listPlates({ ...query, plate: plate?.text, match: plate?.match, watchlisted: params.watchlisted }, signal),
        };
        case 'speeds': return { kind, page: await listSpeeds({ ...query, over_limit: params.over_limit }, signal) };
        case 'faces': return { kind, page: await listFaces({ ...query, name: name || undefined }, signal) };
        case 'reviews': return { kind, page: await listReviews({ ...query, rating: params.rating }, signal) };
      }
    },
    enabled: isAuthenticated && allowed && status.data === true && (!dated || settled),
    // Turning a page keeps the old rows until the new ones come. Another
    // search does not: its rows would look like the answer.
    placeholderData: (previous, before) => (
      JSON.stringify(before?.queryKey.slice(0, -1)) === JSON.stringify(searchKey) ? previous : undefined
    ),
  });

  const monitors = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated && status.data === true,
  });

  // Any change but the page itself starts at the first page.
  const go = (next: ResultsParams) => {
    void navigate({ to: '/events/results', search: parseResultsParams({ ...next }) });
  };
  const firstPage = () => { if (page) go({ ...params, page: undefined }); };

  return {
    isAuthenticated,
    allowed,
    status,
    kind,
    params,
    /** Another kind keeps the monitor and the time. */
    paramsFor: (next: ResultKind) => parseResultsParams({
      kind: next, monitor_id: params.monitor_id, from: params.from, to: params.to,
    }),
    setFilters: (next: Partial<ResultsParams>) => go({ ...params, ...next, page: undefined }),
    setPage: (next: number) => go({ ...params, page: next }),
    plate,
    searchPlate: (text: string, match: PlateMatch) => {
      const clean = cleanPlate(text);
      usePrivateSearch.setState({ plate: clean ? { text: clean, match } : null });
      firstPage();
    },
    name,
    searchName: (text: string) => {
      usePrivateSearch.setState({ name: text.trim() });
      firstPage();
    },
    clearFilters: () => {
      if (kind === 'plates') usePrivateSearch.setState({ plate: null });
      if (kind === 'faces') usePrivateSearch.setState({ name: '' });
      go({ kind: params.kind });
    },
    filtered: Boolean(looksFor) || Object.keys(filters).some((k) => k !== 'kind'),
    monitors: monitors.data ?? [],
    monitorName: (id: number) => monitors.data?.find((m) => m.id === id)?.name,
    results,
    found: results.data,
  };
}

export type ResultsPageState = ReturnType<typeof useResultsPage>;
