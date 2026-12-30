import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getMonitorVision, saveMonitorVision, type MonitorVisionSwitches } from '@/api/vision';
import { useVisionProvider } from './useVisionProvider';

/** Whether a zm-next monitor's events are described, with a draft of the changes. Null, for a monitor on zmc, asks nothing. */
export function useMonitorVision(monitorId: number | null) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['zmnext-monitor-vision', monitorId],
    queryFn: () => getMonitorVision(monitorId!),
    enabled: monitorId != null,
    staleTime: 60_000,
  });
  const [draft, setDraft] = useState<Partial<MonitorVisionSwitches>>({});
  const saved = q.data;
  const value = {
    describe_events: draft.describe_events ?? saved?.describe_events ?? false,
    review_events: draft.review_events ?? saved?.review_events ?? false,
  };
  const settings = useVisionProvider(saved?.provider != null).data;

  return {
    /** Undefined on a zm-api that can't do this, and until it answers. */
    saved,
    value,
    /** Undefined for a user who may not see the providers. */
    provider: settings?.providers.find((p) => p.name === saved?.provider),
    address: settings?.server_url,
    changed: saved != null && (value.describe_events !== saved.describe_events || value.review_events !== saved.review_events),
    change: (switches: Partial<MonitorVisionSwitches>) => setDraft({ ...draft, ...switches }),
    reset: () => setDraft({}),
    refetch: () => { void q.refetch(); },
    save: async () => {
      if (monitorId == null) return;
      qc.setQueryData(['zmnext-monitor-vision', monitorId], await saveMonitorVision(monitorId, value));
      setDraft({});
      // The pipeline has other stages now, and the worker's problems can change with them.
      for (const key of ['zmnext-pipeline', 'zmnext']) void qc.invalidateQueries({ queryKey: [key, monitorId] });
    },
  };
}
