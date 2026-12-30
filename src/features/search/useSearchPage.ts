import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { classifyApiError, shouldRetryQuery } from '@/api/client';
import { getAllMonitors } from '@/api/monitors';
import { getSearchIndexProgress, searchEvents, similarEvents, type SearchStatus } from '@/api/search';
import { usePerms } from '@/features/auth/usePerms';
import { useServerTimeZoneStatus } from '@/features/config/useDateTimeFormat';
import { useMirroredState } from '@/hooks/useMirroredState';
import { useAuthStore } from '@/stores/auth';
import { parseSearchPageParams, splitClasses, toSearchQuery, type SearchPageParams } from './searchParams';
import { SEARCH_STATUS_KEY, useSearchStatus } from './useSearchStatus';

/** How many events one search returns; zm-api allows up to 50 and has no pages. */
const RESULTS = 20;

export type SearchFilters = Pick<SearchPageParams, 'monitor_id' | 'from' | 'to' | 'class'>;

/**
 * Event search (`/events/search`). The URL holds the search that ran; the box
 * holds what is being typed, and becomes the URL on submit. One search can
 * cost a run of a language model, so nothing searches while typing.
 */
export function useSearchPage() {
  const params: SearchPageParams = useSearch({ from: '/events/search' });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isAuthenticated, accessToken } = useAuthStore();
  const { can } = usePerms();
  const allowed = can('events', 'View');
  const status = useSearchStatus();
  const { timeZone, settled } = useServerTimeZoneStatus();
  const [question, setQuestion] = useMirroredState(params.q ?? '');

  const { q, like } = params;
  const asked = q !== undefined || like !== undefined;
  const dated = params.from !== undefined || params.to !== undefined;

  const search = useQuery({
    queryKey: ['search', params, dated ? timeZone : undefined],
    queryFn: async ({ signal }) => {
      const outcome = like
        ? await similarEvents(like, RESULTS, signal)
        : await searchEvents({ ...toSearchQuery(params, timeZone), k: RESULTS }, signal);
      if (outcome.off) {
        queryClient.setQueryData<SearchStatus>(SEARCH_STATUS_KEY, { on: false, reason: outcome.reason });
        return null;
      }
      return outcome;
    },
    // A status check that failed does not stop a search: that has its own error.
    enabled: isAuthenticated && allowed && asked && !status.isPending
      && status.data?.on !== false && (!dated || settled),
    // Nothing came back while search was off, so ask again once it is on.
    staleTime: (query) => (query.state.data === null ? 0 : 5 * 60_000),
    // Coming back to the tab must not run the model again.
    refetchOnWindowFocus: false,
    // zm-api's own failure repeats; a lost connection may not.
    retry: (count, error) => classifyApiError(error) !== 'unknown' && shouldRetryQuery(count, error),
  });

  const monitors = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated && status.data?.on === true,
  });
  const monitorName = (id: number) => monitors.data?.find((m) => m.id === id)?.name;

  // Extra detail for an administrator, so a failure stays quiet.
  const index = useQuery({
    queryKey: ['search', 'index'],
    queryFn: getSearchIndexProgress,
    enabled: isAuthenticated && allowed && can('system', 'View') && status.data?.on === true,
    refetchInterval: (query) => (query.state.data?.complete === false ? 30_000 : false),
    retry: false,
  });
  const indexing = index.data && !index.data.complete && index.data.state !== 'off' ? index.data : null;

  const go = (next: SearchPageParams) => {
    void navigate({ to: '/events/search', search: parseSearchPageParams({ ...next }) });
  };
  const filters: SearchFilters = {
    monitor_id: params.monitor_id, from: params.from, to: params.to, class: params.class,
  };

  return {
    isAuthenticated,
    accessToken,
    allowed,
    status,
    params,
    asked,
    question,
    setQuestion,
    /** Run the box, or a ready question, with the filters that are set. */
    submit: (text: string = question) => {
      setQuestion(text);
      go({ ...filters, q: text });
    },
    filters,
    filterCount: Object.values(filters).filter((v) => v !== undefined).length,
    applyFilters: (next: SearchFilters) => go({ ...next, q: question }),
    dropFilter: (key: keyof SearchFilters, label?: string) => go({
      ...params,
      [key]: label ? splitClasses(params.class).filter((c) => c !== label).join(',') : undefined,
    }),
    clearFilters: () => go({ q }),
    monitors: monitors.data ?? [],
    monitorName,
    indexing,
    search,
    searching: search.isFetching && !search.data,
    found: search.data ?? null,
  };
}

export type SearchPageState = ReturnType<typeof useSearchPage>;
