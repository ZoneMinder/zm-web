import { useQuery } from '@tanstack/react-query';
import { ApiClientError, shouldRetryQuery } from '@/api/client';
import { getZmNextModels, getZmNextPlugins } from '@/api/zmnext';

/**
 * What the server's zm-next can run, and the models it can load. They change
 * only when someone installs something, and an older zm-api has neither, so
 * each is asked for once.
 */
export function usePlugins(enabled: boolean) {
  const plugins = useQuery({
    queryKey: ['zmnext-plugins'],
    queryFn: getZmNextPlugins,
    enabled,
    staleTime: Infinity,
    // 503 is zm-next not being installed, not a server having a bad moment.
    retry: (count, e) => !(e instanceof ApiClientError && e.status === 503) && shouldRetryQuery(count, e),
    retryOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const models = useQuery({
    queryKey: ['zmnext-models'],
    queryFn: getZmNextModels,
    enabled: enabled && plugins.isSuccess,
    // Somebody told to fetch a model comes back to see whether it worked.
    staleTime: (query) => (query.state.data?.no_model ? 0 : 5 * 60_000),
  });
  return {
    plugins: plugins.data?.plugins ?? [],
    models: models.data?.models ?? [],
    /** The model a detector gets when nobody chose one. Undefined on a zm-api that doesn't say. */
    defaultModel: models.data?.default,
    noModel: models.data?.no_model,
    /** Null until known. False on a zm-api that can't say, and with a zm-next too old to describe its plugins. */
    available: plugins.isSuccess ? plugins.data.plugins.length > 0 : plugins.isError ? false : null,
    loading: enabled && (plugins.isLoading || models.isLoading),
  };
}
