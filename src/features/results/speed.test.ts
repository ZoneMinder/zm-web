import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatSpeed, formatSpeedWithMargin, regionSpeedUnit } from './speed';

afterEach(() => { vi.restoreAllMocks(); });
const browser = (language: string) => vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);

describe('regionSpeedUnit', () => {
  it.each([
    ['en-US', 'mph'], ['en-GB', 'mph'], ['es-PR', 'mph'],
    ['en-AU', 'kmh'], ['de-DE', 'kmh'], ['de', 'kmh'], ['pt-BR', 'kmh'],
  ])('%s reads %s', (language, unit) => {
    browser(language);
    expect(regionSpeedUnit()).toBe(unit);
  });

  it('falls back to km/h when the browser gives no usable language', () => {
    browser('not a language');
    expect(regionSpeedUnit()).toBe('kmh');
  });
});

describe('speeds in words', () => {
  it('shows the margin with the speed', () => {
    expect(formatSpeedWithMargin(47.3, 1.6, 'kmh', 'en')).toBe('47.3 ± 1.6 km/h');
    expect(formatSpeedWithMargin(47.3, 1.6, 'mph', 'en')).toBe('29.4 ± 1.0 mph');
    expect(formatSpeedWithMargin(47.3, 1.6, 'kmh', 'de')).toBe('47,3 ± 1,6 km/h');
  });

  it('gives a limit set in miles back as it was set', () => {
    expect(formatSpeed(40.23, 'mph', 'en')).toBe('25 mph');
    expect(formatSpeed(40, 'kmh', 'en')).toBe('40 km/h');
  });
});
