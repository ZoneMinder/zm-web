/**
 * When a live picture has stopped, told from the pictures themselves: a
 * WebRTC element goes on counting time, and stays "connected", after the
 * camera has gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePictureStopped, videoPicture } from './usePictureStopped';

const START = new Date('2026-12-31T08:41:00Z').getTime();
const S = 1000;

let visible = true;
beforeEach(() => {
  visible = true;
  vi.useFakeTimers({ now: START });
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (visible ? 'visible' : 'hidden'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

/** A picture counter the test moves by hand, or by itself every `everyMs`. */
function camera() {
  let count = 0;
  let held = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    read: () => (held ? null : count),
    send: () => { count += 1; },
    hold: (on: boolean) => { held = on; },
    run: (everyMs: number) => { timer = setInterval(() => { count += 1; }, everyMs); },
    stop: () => clearInterval(timer),
  };
}

const render = (read: () => number | null, props = { on: true, key: 1 as number }) =>
  renderHook(({ on, key }) => usePictureStopped(on, key, read), { initialProps: props });

describe('usePictureStopped', () => {
  it('says since when, some seconds after the last picture, and takes it back when pictures return', () => {
    const cam = camera();
    const { result } = render(cam.read);
    cam.run(100);
    pass(20 * S);
    expect(result.current).toBeNull();

    cam.stop();
    pass(4 * S);
    expect(result.current).toBeNull();
    pass(3 * S);
    // To the second: the pictures are looked at once a second.
    const since = result.current?.since;
    expect(since).toBeGreaterThanOrEqual(START + 20 * S);
    expect(since).toBeLessThanOrEqual(START + 21 * S);
    pass(60 * S);
    expect(result.current?.since).toBe(since);

    cam.send();
    pass(S);
    expect(result.current).toBeNull();
  });

  it.each([[1], [2], [4], [10]])('leaves a camera alone that sends a picture every %i s', (seconds) => {
    const cam = camera();
    const { result } = render(cam.read);
    cam.send();
    cam.run(seconds * S);
    for (let i = 0; i < 120; i += 1) {
      pass(S);
      expect(result.current).toBeNull();
    }
  });

  it('still notices when a slow camera stops', () => {
    const cam = camera();
    const { result } = render(cam.read);
    cam.run(4 * S);
    pass(40 * S);
    cam.stop();
    pass(20 * S);
    expect(result.current?.since).toBe(START + 40 * S);
  });

  it('forgets one long gap once pictures flow again', () => {
    const cam = camera();
    const { result } = render(cam.read);
    cam.run(100);
    pass(20 * S);
    cam.stop();
    pass(60 * S);
    cam.run(100);
    pass(20 * S);
    cam.stop();
    pass(8 * S);
    expect(result.current).not.toBeNull();
  });

  it('gives no time for a stream that never showed a picture', () => {
    const { result } = render(() => 0);
    pass(4 * S);
    expect(result.current).toBeNull();
    pass(3 * S);
    expect(result.current).toMatchObject({ since: null });
  });

  it('does not take a player that starts counting again for a new picture', () => {
    let count = 0;
    const { result } = render(() => count);
    for (let i = 0; i < 10; i += 1) { count += 10; pass(S); }
    pass(3 * S);
    count = 0;
    pass(4 * S);
    expect(result.current).not.toBeNull();
    count = 5;
    pass(S);
    expect(result.current).toBeNull();
  });

  it('does not count the time a player is paused', () => {
    const cam = camera();
    const { result } = render(cam.read);
    cam.run(100);
    pass(10 * S);
    cam.stop();
    cam.hold(true);
    pass(60 * S);
    expect(result.current).toBeNull();
    cam.hold(false);
    pass(3 * S);
    expect(result.current).toBeNull();
  });

  it('does not count the time the tab is hidden', () => {
    const cam = camera();
    const { result } = render(cam.read);
    cam.run(100);
    pass(10 * S);
    cam.stop();
    visible = false;
    pass(60 * S);
    visible = true;
    pass(3 * S);
    expect(result.current).toBeNull();
  });

  it('keeps a warning that was already up when the player pauses itself', () => {
    const cam = camera();
    const { result } = render(cam.read);
    cam.run(100);
    pass(10 * S);
    cam.stop();
    pass(10 * S);
    const since = result.current?.since;
    expect(since).toBeGreaterThan(START);
    cam.hold(true);
    pass(10 * S);
    expect(result.current?.since).toBe(since);
  });

  it('is silent while off, and starts afresh for another camera', () => {
    const { result, rerender } = render(() => 0);
    pass(10 * S);
    expect(result.current).not.toBeNull();
    rerender({ on: true, key: 2 });
    expect(result.current).toBeNull();
    pass(10 * S);
    expect(result.current).not.toBeNull();
    rerender({ on: false, key: 2 });
    expect(result.current).toBeNull();
  });
});

describe('videoPicture', () => {
  function video(props: { paused?: boolean; currentTime?: number; frames?: number; readyState?: number; error?: object }) {
    const el = document.createElement('video');
    Object.defineProperty(el, 'readyState', { value: props.readyState ?? 0 });
    Object.defineProperty(el, 'error', { value: props.error ?? null });
    Object.defineProperty(el, 'paused', { value: props.paused ?? false });
    Object.defineProperty(el, 'currentTime', { value: props.currentTime ?? 0 });
    if (props.frames != null) {
      Object.assign(el, { getVideoPlaybackQuality: () => ({ totalVideoFrames: props.frames }) });
    }
    return el;
  }

  it('is the count of pictures, not the clock, which WebRTC keeps moving', () => {
    expect(videoPicture(video({ frames: 43, currentTime: 53 }))).toBe(43);
  });

  it('is what Firefox painted, where its standard count stays at zero', () => {
    const el = Object.assign(video({ frames: 0, currentTime: 4.5 }), { mozPaintedFrames: 20 });
    expect(videoPicture(el)).toBe(20);
  });

  it('is the clock in a browser that does not count', () => {
    expect(videoPicture(video({ currentTime: 5.5 }))).toBe(5.5);
  });

  it('is no picture while a browser that counts has counted none, though the clock runs', () => {
    expect(videoPicture(video({ currentTime: 5.5, frames: 0 }))).toBe(0);
    expect(videoPicture(Object.assign(video({ currentTime: 5.5 }), { mozPaintedFrames: 0 }))).toBe(0);
  });

  // hls.js after a decode error: paused, though nobody pressed Pause.
  it('goes on counting for a player that paused because it failed or is empty', () => {
    expect(videoPicture(video({ paused: true, frames: 43, readyState: 4, error: {} }))).toBe(43);
    expect(videoPicture(video({ paused: true, frames: 0, readyState: 0 }))).toBe(0);
  });

  it('says nothing about a paused or missing player', () => {
    expect(videoPicture(video({ paused: true, frames: 43, readyState: 4 }))).toBeNull();
    expect(videoPicture(null)).toBeNull();
  });
});
