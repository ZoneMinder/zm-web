import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { stoppedReason, streamErrorText } from './workerText';
import type { WorkerHealth } from './workerHealth';

const t = ((key: string, values: Record<string, string> = {}) =>
  key.replace(/\{\{(\w+)\}\}/g, (_, name: string) => values[name])) as unknown as TFunction;

describe('streamErrorText', () => {
  it.each([
    ['capture_failed', 'End of file', 'The camera stopped sending'],
    ['capture_failed', null, 'The camera stopped sending'],
    ['connection_failed', 'Connection refused', 'The camera refused the connection'],
    ['connection_failed', 'Operation timed out', 'The camera did not answer in time'],
    ['connection_failed', 'Connection timed out', 'The camera did not answer in time'],
    ['connection_failed', 'No route to host', 'The camera cannot be reached'],
    ['connection_failed', 'Host is down', 'The camera cannot be reached'],
    ['connection_failed', 'Server returned 404 Not Found', 'The camera has no stream at this address'],
  ])('%s, %s: %s', (state, error, words) => {
    expect(streamErrorText(t, { state, error })).toBe(words);
  });

  it('gives any other error as it came, and nothing where there is none', () => {
    expect(streamErrorText(t, { state: 'capture_failed', error: 'Something new' })).toBe('Something new');
    expect(streamErrorText(t, { state: 'connection_failed', error: null })).toBe('');
  });
});

describe('stoppedReason', () => {
  const health = (over: Partial<WorkerHealth>): WorkerHealth => ({
    state: 'running', reason: null, streams: [], degraded: [], problems: [], restarts: 0, version: null, ...over,
  });
  const stream = (state: string, error: string | null = null) => ({ id: '0', state, error, since_ms: 0 });

  it('is what is wrong with the camera, with the original kept', () => {
    expect(stoppedReason(t, health({ streams: [stream('capture_failed', 'End of file')] })))
      .toEqual({ text: 'The camera stopped sending', original: 'End of file' });
    expect(stoppedReason(t, health({ streams: [stream('auth_failed', 'Server returned 401 Unauthorized')] })))
      .toEqual({ text: 'Sign-in refused', original: 'Server returned 401 Unauthorized' });
  });

  it('is the worker when that is what stopped', () => {
    expect(stoppedReason(t, health({ state: 'stopped' })))
      .toEqual({ text: 'The capture worker is not running', original: null });
    expect(stoppedReason(t, health({ state: 'gaveUp', reason: 'exit code 1' })))
      .toEqual({ text: 'The capture worker is not running', original: 'exit code 1' });
  });

  it('is nothing while the worker says all is well', () => {
    expect(stoppedReason(t, health({ streams: [stream('streaming')] }))).toBeNull();
    expect(stoppedReason(t, health({ state: 'starting' }))).toBeNull();
    expect(stoppedReason(t, undefined)).toBeNull();
  });
});
