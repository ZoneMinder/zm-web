import { useQuery } from '@tanstack/react-query';
import { getRedactionStatus } from '@/api/redactions';
import { usePerms } from '@/features/auth/usePerms';
import { useAuthStore } from '@/stores/auth';

/**
 * Whether this zm-api makes redacted copies. What leads to them asks this
 * first, so an older zm-api shows no way in.
 */
export function useRedactStatus() {
  const { isAuthenticated } = useAuthStore();
  const { can } = usePerms();
  return useQuery({
    queryKey: ['redactions', 'status'],
    queryFn: getRedactionStatus,
    enabled: isAuthenticated && can('events', 'View'),
    // It changes when an admin installs another zm-api.
    staleTime: 10 * 60_000,
    retry: false,
  });
}
