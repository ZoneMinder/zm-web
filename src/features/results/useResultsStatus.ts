import { useQuery } from '@tanstack/react-query';
import { getResultsStatus } from '@/api/results';
import { usePerms } from '@/features/auth/usePerms';
import { useAuthStore } from '@/stores/auth';

/**
 * Whether this zm-api keeps plates, speeds, faces and reviews. What leads to
 * them asks this first, so an older zm-api shows no way in.
 */
export function useResultsStatus() {
  const { isAuthenticated } = useAuthStore();
  const { can } = usePerms();
  return useQuery({
    queryKey: ['results', 'status'],
    queryFn: getResultsStatus,
    enabled: isAuthenticated && can('events', 'View'),
    // It changes when an admin installs another zm-api.
    staleTime: 10 * 60_000,
    retry: false,
  });
}
