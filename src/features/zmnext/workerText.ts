import type { TFunction } from 'i18next';
import type { StreamHealth } from '@/api/zmnext';
import type { WorkerHealth } from './workerHealth';

/** The state of one of a worker's camera streams, in words. */
export function streamStateText(t: TFunction, state: string): string {
  switch (state) {
    case 'streaming': return t('Connected');
    case 'connection_failed': return t('Cannot connect');
    case 'capture_failed': return t('No picture');
    case 'auth_failed': return t('Sign-in refused');
    default: return state;
  }
}

/**
 * Why a stream has no picture. zm-next passes on FFmpeg's own words, such as
 * "End of file"; the common ones are put in plain ones here. Show the original
 * near them, for whoever is asked to help.
 */
export function streamErrorText(t: TFunction, { state, error }: Pick<StreamHealth, 'state' | 'error'>): string {
  const says = (words: RegExp) => words.test(error ?? '');
  if (says(/end of file/i) || (!error && state === 'capture_failed')) return t('The camera stopped sending');
  if (says(/connection refused/i)) return t('The camera refused the connection');
  if (says(/timed out|timeout/i)) return t('The camera did not answer in time');
  if (says(/no route to host|host is down|unreachable/i)) return t('The camera cannot be reached');
  if (says(/404 not found/i)) return t('The camera has no stream at this address');
  return error ?? '';
}

/** Why there is no picture, as far as the worker knows, or null when it knows of nothing. */
export function stoppedReason(t: TFunction, health: WorkerHealth | undefined): { text: string; original: string | null } | null {
  if (!health) return null;
  if (['stopped', 'failed', 'gaveUp', 'unsupervised'].includes(health.state)) {
    return { text: t('The capture worker is not running'), original: health.reason };
  }
  const stream = health.streams.find((s) => s.state !== 'streaming');
  if (!stream) return null;
  const why = stream.state === 'auth_failed' ? '' : streamErrorText(t, stream);
  return { text: why || streamStateText(t, stream.state), original: stream.error ?? null };
}

/** What a worker goes without while one of its parts is down. */
export function effectText(t: TFunction, effect: string, component: string): string {
  switch (effect) {
    case 'detections_dropped': return t('Detections are being dropped ({{component}})', { component });
    case 'stage_skipped': return t('A step is being skipped ({{component}})', { component });
    default: return `${component}: ${effect}`;
  }
}
