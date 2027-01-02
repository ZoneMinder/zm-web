import { describe, expect, it } from 'vitest';
import { averageArea, normalizeScale, reviewCanvasWidth } from './reviewScale';
import { fitPlacements, scaledCells } from './reviewWall';
import type { Monitor } from '@/types';

describe('averageArea', () => {
  it('is 0 with no monitors', () => {
    expect(averageArea([])).toBe(0);
  });

  it('averages W*H over the displayed monitors', () => {
    expect(averageArea([
      { width: 640, height: 480 },
      { width: 1920, height: 1080 },
    ])).toBe((640 * 480 + 1920 * 1080) / 2);
  });
});

describe('normalizeScale', () => {
  it('is 1 when the monitor is exactly average', () => {
    const sizes = [{ width: 640, height: 480 }, { width: 640, height: 480 }];
    expect(normalizeScale(sizes[0], averageArea(sizes))).toBeCloseTo(1);
  });

  it('shrinks the big camera and grows the small one', () => {
    const sizes = [{ width: 640, height: 480 }, { width: 1920, height: 1080 }];
    const avg = averageArea(sizes);
    expect(normalizeScale(sizes[0], avg)).toBeGreaterThan(1);
    expect(normalizeScale(sizes[1], avg)).toBeLessThan(1);
  });

  it('falls back to 1 on a degenerate area', () => {
    expect(normalizeScale({ width: 0, height: 0 }, 100)).toBe(1);
    expect(normalizeScale({ width: 640, height: 480 }, 0)).toBe(1);
  });
});

describe('reviewCanvasWidth', () => {
  it('multiplies width by normalise, zoom and scale', () => {
    const size = { width: 1920, height: 1080 };
    const avg = averageArea([size]);
    expect(reviewCanvasWidth(size, avg, 0.5)).toBe(960);
    expect(reviewCanvasWidth(size, avg, 0.5, 2)).toBe(1920);
  });

  it('never goes below 120px', () => {
    expect(reviewCanvasWidth({ width: 320, height: 240 }, 320 * 240, 0.1)).toBe(120);
  });
});

describe('review wall with monitors of unknown size', () => {
  // Width/Height 0: zmc detects the size at start and zm-api has no figure.
  const auto = [
    { id: 1, width: 0, height: 0, orientation: null },
    { id: 2, width: 0, height: 0, orientation: null },
  ] as unknown as Monitor[];

  it('Fit fills the wall instead of capping at a few dozen pixels', () => {
    const placed = fitPlacements(auto, 1891, 704, {})!;
    // Two 16:9 tiles side by side across 1891 px are about 940 px wide each.
    expect(Number(placed.get(1)!.width)).toBeGreaterThan(900);
    expect(Number(placed.get(2)!.width)).toBeGreaterThan(900);
  });

  it('Scale sizes them as 1080p frames, not at the 120 px floor', () => {
    expect(scaledCells(auto, 0.5, {}).get(1)!.width).toBe(960);
  });
});
