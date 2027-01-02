import { useQuery } from '@tanstack/react-query';
import { hasActivityLog } from '@/api/activity';
import { usePerms } from '@/features/auth/usePerms';
import { useAuthStore } from '@/stores/auth';

/**
 * Whether to lead this person to the activity log: they are an administrator
 * and the server keeps one. While that is not known, no.
 */
export function useActivityLog(): boolean {
  const { isAuthenticated } = useAuthStore();
  const { can } = usePerms();
  const allowed = isAuthenticated && can('system', 'Edit');
  const { data } = useQuery({
    queryKey: ['activity', 'available'],
    queryFn: hasActivityLog,
    enabled: allowed,
    // It changes when someone installs another zm-api.
    staleTime: 30 * 60_000,
    retry: false,
  });
  return allowed && data === true;
}
