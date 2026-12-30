import { useNavigate, useSearch } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ApiClientError } from '@/api/client';
import { exportActivity, listActivity } from '@/api/activity';
import { usePerms } from '@/features/auth/usePerms';
import { useServerTimeZoneStatus } from '@/features/config/useDateTimeFormat';
import { downloadBlob, exportStamp } from '@/lib/tableExport';
import { useAuthStore } from '@/stores/auth';
import { activeFilters, parseActivityParams, toActivityQuery, type ActivityFilters, type ActivityParams } from './activityParams';

const PAGE_SIZE = 50;

/** The activity log (`/activity`). The URL holds the filters and the page. */
export function useActivityPage() {
  const params: ActivityParams = useSearch({ from: '/activity/' });
  const navigate = useNavigate();
  const { isAuthenticated } = useAuthStore();
  const { can } = usePerms();
  const allowed = can('system', 'Edit');
  const { timeZone, settled } = useServerTimeZoneStatus();
  const dated = params.from !== undefined || params.to !== undefined;

  const { page = 1, ...filters } = params;
  const list = useQuery({
    queryKey: ['activity', 'list', params, dated ? timeZone : undefined],
    queryFn: () => listActivity({
      page: page > 1 ? page : undefined,
      page_size: PAGE_SIZE,
      ...toActivityQuery(filters, timeZone),
    }),
    enabled: isAuthenticated && allowed && (!dated || settled),
  });

  const download = useMutation({
    mutationFn: () => exportActivity(toActivityQuery(filters, timeZone)),
    onSuccess: ({ blob, filename }) => downloadBlob(blob, filename ?? `activity-${exportStamp()}.csv`),
  });

  const go = (next: ActivityParams) => {
    download.reset();
    void navigate({ to: '/activity', search: parseActivityParams({ ...next }) });
  };

  return {
    isAuthenticated,
    allowed,
    /** A zm-api from before the audit log. */
    missing: list.error instanceof ApiClientError && list.error.isNotFound,
    params,
    filters: filters satisfies ActivityFilters,
    active: activeFilters(params),
    applyFilters: (next: ActivityFilters) => go(next),
    dropFilter: (key: keyof ActivityFilters) => go({ ...filters, [key]: undefined }),
    clearFilters: () => go({}),
    goToPage: (n: number) => go({ ...params, page: n }),
    list,
    entries: list.data?.items ?? [],
    download,
  };
}

export type ActivityPageState = ReturnType<typeof useActivityPage>;
