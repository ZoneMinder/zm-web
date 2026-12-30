import { useQuery } from '@tanstack/react-query';
import { createMediaToken } from '@/api/redactions';
import { useAuthStore } from '@/stores/auth';

/** The token lasts an hour (`createMediaToken`). */
const RENEW_MS = 50 * 60_000;

/**
 * A token for `<img>` and `<video>` addresses. Zm-api does not take the
 * session's own token for redacted copies.
 *
 * `renew` puts a fresh one in place in time, which loads the media again. That
 * suits pictures. A video would start over, so its player asks when it needs one.
 */
export function useMediaToken(use: string, { renew = false } = {}) {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ['media-token', user?.user, use],
    queryFn: async () => (await createMediaToken()).token,
    staleTime: Infinity,
    gcTime: 0,
    refetchInterval: renew && RENEW_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
