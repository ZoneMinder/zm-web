import { useTranslation } from 'react-i18next';
import { useUiStore, type SpeedUnit } from '@/stores/ui';

/** Where road signs are in miles per hour. */
const MPH_REGIONS = new Set(['US', 'GB', 'PR', 'VI', 'GU', 'AS', 'MP', 'GG', 'JE', 'IM']);
const KM_PER_MILE = 1.609344;

/**
 * The unit of the browser's region. Not of the page's language: that is one
 * English for London, New York and Sydney.
 */
export function regionSpeedUnit(): SpeedUnit {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    return region && MPH_REGIONS.has(region) ? 'mph' : 'kmh';
  } catch {
    return 'kmh';
  }
}

const inUnit = (kmh: number, unit: SpeedUnit) => (unit === 'mph' ? kmh / KM_PER_MILE : kmh);

export function formatSpeed(kmh: number, unit: SpeedUnit, locale?: string, minimumFractionDigits = 0): string {
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: unit === 'mph' ? 'mile-per-hour' : 'kilometer-per-hour',
    minimumFractionDigits,
    maximumFractionDigits: 1,
  }).format(inUnit(kmh, unit));
}

/** Both to one decimal place, also when that is a zero. */
export function formatSpeedWithMargin(kmh: number, margin: number, unit: SpeedUnit, locale?: string): string {
  const speed = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    .format(inUnit(kmh, unit));
  return `${speed} ± ${formatSpeed(margin, unit, locale, 1)}`;
}

/** Speeds in the unit the viewer chose, or their region's. */
export function useSpeedFormat() {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const chosen = useUiStore((s) => s.speedUnit);
  const unit = chosen ?? regionSpeedUnit();
  return {
    speed: (kmh: number) => formatSpeed(kmh, unit, locale),
    withMargin: (kmh: number, margin: number) => formatSpeedWithMargin(kmh, margin, unit, locale),
  };
}
