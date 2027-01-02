import { useEffect, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '@/api/client';
import { getEvent } from '@/api/events';
import {
  createRedaction, createRedactionPreview, deleteRedaction, getRedaction, getRedactionPreview, listRedactions,
  type RedactionJob, type RedactionRequest,
} from '@/api/redactions';
import { usePerms } from '@/features/auth/usePerms';
import { isJobFinished } from '@/features/events/eventMedia';
import { useAuthStore } from '@/stores/auth';
import { useRedactStatus } from './useRedactStatus';

/** How often a job is looked at. The server works on one at a time, so those that wait are asked less. */
const RUNNING_MS = 3000;
const WAITING_MS = 6000;

const isGone = (error: unknown) => error instanceof ApiClientError && error.isNotFound;

export const isExpired = (job: RedactionJob) => job.expires_at != null && Date.parse(job.expires_at) <= Date.now();

/**
 * Redacted copies of one event (`/events/$eventId/redact`). The server keeps
 * the jobs, so leaving the page loses nothing but an unsent form.
 */
export function useRedactPage(eventId: number) {
  const qc = useQueryClient();
  const { isAuthenticated, user } = useAuthStore();
  const { can } = usePerms();
  const allowed = can('events', 'View');
  const status = useRedactStatus();
  const on = isAuthenticated && allowed && status.data === true && eventId > 0;

  const event = useQuery({ queryKey: ['event', eventId], queryFn: () => getEvent(eventId), enabled: on });

  // By account: a picture or a name must not reach the next one to sign in.
  const account = user?.user;
  const key = ['redactions', account, eventId];
  const listKey = [...key, 'jobs'];
  const list = useQuery({ queryKey: listKey, queryFn: () => listRedactions(eventId), enabled: on, staleTime: 0 });

  const going = (list.data ?? []).filter((job) => !isJobFinished(job.status));
  const live = useQueries({
    queries: going.map((job) => ({
      queryKey: [...key, 'job', job.id],
      queryFn: () => getRedaction(eventId, job.id),
      staleTime: 0,
      refetchInterval: (q: { state: { data?: RedactionJob; error: unknown } }) => {
        const now = q.state.data?.status;
        if (isJobFinished(now) || isGone(q.state.error)) return false;
        return now === 'running' ? RUNNING_MS : WAITING_MS;
      },
    })),
  });
  // One that ended, or that somebody else deleted, is no longer as the list has it.
  const settled = going.filter((_, i) => isJobFinished(live[i]?.data?.status) || live[i]?.error).map((job) => job.id).join();
  useEffect(() => {
    if (settled) void qc.invalidateQueries({ queryKey: ['redactions', account, eventId, 'jobs'] });
  }, [settled, account, eventId, qc]);

  const refresh = () => qc.invalidateQueries({ queryKey: key });

  const jobs = (list.data ?? []).map((job) => live.find((q) => q.data?.id === job.id)?.data ?? job);
  const previews = jobs.filter((job) => job.kind === 'redact_preview');
  /** The one being made, else the newest that still has its pictures, else why there is none. */
  const previewJob = previews.find((job) => !isJobFinished(job.status))
    ?? previews.find((job) => job.status === 'done' && !isExpired(job))
    ?? previews.find((job) => job.status === 'failed' && job === previews[0]);
  const ready = previewJob?.status === 'done' ? previewJob : undefined;
  const preview = useQuery({
    queryKey: [...key, 'preview', ready?.id],
    queryFn: () => getRedactionPreview(eventId, ready!.id),
    enabled: ready !== undefined,
    staleTime: Infinity,
  });

  // The numbers belong to one preview and mean nothing in another.
  const [picked, setPicked] = useState<{ preview?: number; numbers: number[] }>({ numbers: [] });
  const keep = ready && picked.preview === ready.id ? picked.numbers : [];

  const add = (job: RedactionJob) => {
    qc.setQueryData<RedactionJob[]>(listKey, (old) => [job, ...(old ?? [])]);
    void qc.invalidateQueries({ queryKey: listKey });
  };
  const find = useMutation({ mutationFn: () => createRedactionPreview(eventId), onSuccess: add });
  const make = useMutation({
    mutationFn: (choice: Pick<RedactionRequest, 'cover' | 'style' | 'sound'>) => createRedaction(eventId, {
      ...choice,
      ...(ready && { preview_job_id: ready.id }),
      ...(keep.length > 0 && { keep }),
    }),
    onSuccess: add,
  });
  const remove = useMutation({
    mutationFn: (job: RedactionJob) => deleteRedaction(eventId, job.id),
    // Also after a failure: it may be gone already.
    onSettled: refresh,
  });

  // A job, a preview or the whole event is no longer there. Only the event can say which.
  const lost = [find.error, make.error, remove.error, preview.error, ...live.map((q) => q.error)].some(isGone);
  useEffect(() => {
    if (lost) void qc.invalidateQueries({ queryKey: ['event', eventId], exact: true });
  }, [lost, eventId, qc]);

  return {
    isAuthenticated,
    allowed,
    status,
    event,
    eventMissing: isGone(event.error),
    list,
    refresh: () => { void event.refetch(); void refresh(); },
    copies: jobs.filter((job) => job.kind === 'redact'),
    previewJob,
    preview,
    keep,
    toggleKeep: (number: number) => setPicked({
      preview: ready?.id,
      numbers: keep.includes(number) ? keep.filter((n) => n !== number) : [...keep, number].sort((a, b) => a - b),
    }),
    find,
    make,
    remove,
    /** As zm-api decides it: whoever asked, or may edit the event. */
    canRemove: (job: RedactionJob) => can('events', 'Edit') || (job.created_by != null && job.created_by === user?.uid),
  };
}

export type RedactPageState = ReturnType<typeof useRedactPage>;
