import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { getEvents } from '@/api/events';
import { getMonitor } from '@/api/monitors';
import { listZonesForMonitor } from '@/api/zones';
import { useToast } from '@/components/common/toastStore';
import { usePerms } from '@/features/auth/usePerms';
import { zoneViewDimensions } from '@/features/zones/useZonesPage';
import { toDate } from '@/lib/datetime';
import { useAuthStore } from '@/stores/auth';
import { usesZmNext } from '../engine';
import { useDetectionSettings } from '../useDetectionSettings';
import { useLiveDetections } from '../useLiveDetections';
import { usePipeline } from '../usePipeline';
import { useZmNextStatus } from '../useZmNextStatus';
import { useMonitorVision } from '../vision/useMonitorVision';
import { workingState } from './workingState';
import { zoneRoles } from './zoneRoles';

export const LAST_EVENT_POLL_MS = 30_000;
const NO_FRAME = { width: 0, height: 0 };

/** One monitor's detection page, for both skins: what it looks for, where, when it records and whether it works. */
export function useDetectionPage(monitorId: number) {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const { can } = usePerms();
  const canEdit = can('monitors', 'Edit');

  const monitorQ = useQuery({ queryKey: ['monitor', monitorId], queryFn: () => getMonitor(monitorId) });
  const monitor = monitorQ.data;
  const onZmNext = usesZmNext(monitor);

  const detection = useDetectionSettings(onZmNext ? monitorId : null);
  const vision = useMonitorVision(onZmNext ? monitorId : null);
  const status = useZmNextStatus(monitor);
  const pipelineQ = usePipeline(detection.stored ? monitor : undefined);
  const noModel = detection.stored ? pipelineQ.data?.no_model : detection.noModel;
  const zonesQ = useQuery({
    queryKey: ['zones', monitorId],
    queryFn: () => listZonesForMonitor(monitorId, { page: 1, page_size: 100 }),
    enabled: onZmNext,
  });
  const zones = useMemo(() => zonesQ.data?.items ?? [], [zonesQ.data]);
  const lastEventQ = useQuery({
    queryKey: ['events', 'latest', monitorId],
    queryFn: () => getEvents({ monitor_id: monitorId, page_size: 1, sort: 'start_time', direction: 'desc' }),
    enabled: onZmNext && can('events', 'View'),
    refetchInterval: LAST_EVENT_POLL_MS,
  });
  const last = lastEventQ.data?.items[0];
  const started = toDate(last?.start_date_time);

  const working = monitor ? workingState(monitor, status.health, { failed: status.isError, stored: detection.stored, noModel: noModel != null }) : null;
  const detecting = onZmNext && working != null && working.kind !== 'captureOff' && working.kind !== 'analysisOff';
  const boxes = useLiveDetections(monitorId, detecting);

  const changed = detection.changeCount > 0 || vision.changed;
  useBlocker({
    // Signed out, there is nothing left to save with.
    shouldBlockFn: () => changed && useAuthStore.getState().isAuthenticated && !confirm(t('Leave without saving the detection settings?')),
    enableBeforeUnload: changed,
  });

  const save = useMutation({
    mutationFn: async () => {
      if (detection.changeCount > 0) await detection.save();
      if (vision.changed) await vision.save();
    },
    onSuccess: () => toast.success(t('Detection settings saved.')),
    onError: toast.apiError,
  });

  const [refreshes, setRefreshes] = useState(0);

  return {
    monitorId,
    monitor,
    onZmNext,
    canEdit,
    loading: monitorQ.isLoading,
    error: monitorQ.error,
    refresh: () => {
      setRefreshes((n) => n + 1);
      for (const q of onZmNext ? [monitorQ, zonesQ, lastEventQ] : [monitorQ]) void q.refetch();
      if (onZmNext) {
        status.refetch();
        detection.refetch();
        vision.refetch();
        // Somebody may just have fetched one.
        void qc.invalidateQueries({ queryKey: ['zmnext-models'] });
        void qc.invalidateQueries({ queryKey: ['zmnext-pipeline', monitorId] });
      }
    },
    frame: monitor ? zoneViewDimensions(monitor) : NO_FRAME,
    /** Changes when a video that failed is worth another try. */
    videoTry: `${refreshes}-${working?.tone === 'danger'}`,
    zones,
    /** Null until the zones are known. */
    roles: zonesQ.data ? zoneRoles(zones) : null,
    zonesFailed: zonesQ.isError,
    detection,
    vision,
    problems: status.health?.problems ?? [],
    noModel,
    working,
    boxes,
    /** The newest event, and how long before the last look it began. */
    lastEvent: last && started ? { id: last.id, ageMs: Math.max(0, lastEventQ.dataUpdatedAt - started.getTime()) } : null,
    changed,
    canSave: canEdit && (detection.form != null || vision.saved?.in_use === true),
    save: () => { if (detection.check()) save.mutate(); },
    reset: () => { detection.reset(); vision.reset(); },
    busy: save.isPending,
  };
}

export type DetectionPageState = ReturnType<typeof useDetectionPage>;
