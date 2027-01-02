import { describe, expect, it } from 'vitest';
import type { WorkerHealth } from '../workerHealth';
import { workingState } from './workingState';

const health = (over: Partial<WorkerHealth> = {}): WorkerHealth =>
  ({ state: 'running', reason: null, streams: [], degraded: [], problems: [], restarts: 0, version: null, ...over });
const on = { capturing: 'Always', analysing: 'Always' } as const;
const known = { failed: false, stored: false };
const badStream = { id: '0', state: 'auth_failed', since_ms: 0 };
const badPart = { component: 'zm-infer', effect: 'detections_dropped' };

describe('workingState', () => {
  it.each([
    ['capture off, whatever the worker does', { ...on, capturing: 'None' }, health({ state: 'stopped' }), known, 'captureOff'],
    ['analysis off', { ...on, analysing: 'None' }, health(), known, 'analysisOff'],
    ['analysis off, but it runs its own pipeline', { ...on, analysing: 'None' }, health(), { failed: false, stored: true }, 'ok'],
    ['not known yet', on, undefined, known, 'loading'],
    ['not readable', on, undefined, { failed: true, stored: false }, 'unknown'],
    ['stopped until someone watches', { ...on, capturing: 'Ondemand' }, health({ state: 'stopped' }), known, 'onDemand'],
    ['stopped', on, health({ state: 'stopped' }), known, 'down'],
    ['run by nobody', on, health({ state: 'unsupervised' }), known, 'unsupervised'],
    ['starting', on, health({ state: 'starting' }), known, 'starting'],
    ['a camera that fails beats a part that is missing', on, health({ streams: [badStream], degraded: [badPart] }), known, 'camera'],
    ['a stream that recovered', on, health({ streams: [{ ...badStream, state: 'streaming' }] }), known, 'ok'],
    ['a part missing', on, health({ degraded: [badPart] }), known, 'degraded'],
    ['something zm-api says is wrong', on, health({ problems: [{ text: 'The GPU failed.', stops_recording: false }] }), known, 'problem'],
    ['what stops recording beats a part that is missing', on, health({ degraded: [badPart], problems: [{ text: 'No disk.', stops_recording: true }] }), known, 'notRecording'],
    ['no model to detect with', on, health(), { ...known, noModel: true }, 'problem'],
    ['a camera that fails beats what zm-api says', on, health({ streams: [badStream], problems: [{ text: 'The GPU failed.', stops_recording: false }] }), known, 'camera'],
    ['all well', on, health(), known, 'ok'],
  ] as const)('%s', (_name, monitor, h, flags, kind) => {
    expect(workingState(monitor, h, flags).kind).toBe(kind);
  });

  it('says why it is down', () => {
    expect(workingState(on, health({ state: 'gaveUp', reason: 'no such camera' }), known)).toEqual({ kind: 'down', tone: 'danger', reason: 'no such camera' });
  });
});
