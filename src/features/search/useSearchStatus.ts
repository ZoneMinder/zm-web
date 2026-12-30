import { useQuery } from '@tanstack/react-query';
import { getSearchStatus } from '@/api/search';
import { usePerms } from '@/features/auth/usePerms';
import { useAuthStore } from '@/stores/auth';

export const SEARCH_STATUS_KEY = ['search', 'status'] as const;

/**
 * Whether the server searches events in plain words. Everything that leads to
 * the search page asks this first, so it shows only where search works.
 */
export function useSearchStatus() {
  const { isAuthenticated } = useAuthStore();
  const { can } = usePerms();
  return useQuery({
    queryKey: SEARCH_STATUS_KEY,
    queryFn: getSearchStatus,
    enabled: isAuthenticated && can('events', 'View'),
    // It changes when an admin edits the server's config and restarts it.
    staleTime: 10 * 60_000,
    retry: false,
  });
}
