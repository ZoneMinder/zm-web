import { useQuery } from '@tanstack/react-query';
import { getVisionSettings } from '@/api/vision';
import { usePerms } from '@/features/auth/usePerms';
import { useAuthStore } from '@/stores/auth';

export const VISION_KEY = ['zmnext-vision'];

/** The server's vision model provider. Asks nothing for a user who may not see it. */
export function useVisionProvider(wanted = true) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { can } = usePerms();
  return useQuery({
    queryKey: VISION_KEY,
    queryFn: getVisionSettings,
    enabled: wanted && isAuthenticated && can('system', 'View'),
    staleTime: 60_000,
  });
}

/** Whether to offer the settings page at all: not on a zm-api without it. */
export function useVisionOffered(): boolean {
  return useVisionProvider().isSuccess;
}
