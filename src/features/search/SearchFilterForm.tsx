import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { Chip } from '@/components/common/Chip';
import { Select } from '@/components/common/Select';
import { TextField } from '@/components/common/TextField';
import { useServerTimeZone } from '@/features/config/useDateTimeFormat';
import type { Monitor } from '@/types';
import { MAX_CLASSES, splitClasses, toggleClass } from './searchParams';
import type { SearchFilters } from './useSearchPage';

/**
 * Monitor, time and objects. Nothing applies until Apply, because each change
 * would run the search again.
 */
export function SearchFilterForm({ filters, monitors, onApply }: {
  filters: SearchFilters;
  monitors: Monitor[];
  onApply: (next: SearchFilters) => void;
}) {
  const { t } = useTranslation();
  const timeZone = useServerTimeZone();
  const [monitorId, setMonitorId] = useState(filters.monitor_id);
  const [from, setFrom] = useState(filters.from ?? '');
  const [to, setTo] = useState(filters.to ?? '');
  const [classes, setClasses] = useState(splitClasses(filters.class).join(', '));
  const picked = splitClasses(classes);
  // The labels most detection models use, as the camera stores them.
  const common = [
    { label: 'person', text: t('Person') },
    { label: 'car', text: t('Car') },
    { label: 'truck', text: t('Truck') },
    { label: 'bicycle', text: t('Bicycle') },
    { label: 'dog', text: t('Dog') },
    { label: 'cat', text: t('Cat') },
  ];
  const backwards = from !== '' && to !== '' && from > to;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (backwards) return;
    onApply({ monitor_id: monitorId, from: from || undefined, to: to || undefined, class: classes });
  };

  return (
    <form onSubmit={onSubmit} aria-label={t('Search filters')} className="space-y-3">
      <Select
        label={t('Monitor')}
        size="sm"
        value={monitorId ?? ''}
        onChange={(e) => setMonitorId(Number(e.target.value) || undefined)}
      >
        <option value="">{t('All Monitors')}</option>
        {monitors.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </Select>
      <TextField
        label={t('From')} type="datetime-local" size="sm" value={from}
        onChange={(e) => setFrom(e.target.value)}
      />
      <TextField
        label={t('To')} type="datetime-local" size="sm" value={to}
        onChange={(e) => setTo(e.target.value)}
        error={backwards ? t('To is before From.') : undefined}
      />
      {timeZone && <p className="text-label text-fg-dim">{t('Times are in the server time zone, {{zone}}.', { zone: timeZone })}</p>}
      <div className="space-y-1.5">
        <TextField
          label={t('Objects')} size="sm" value={classes} maxLength={MAX_CLASSES}
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
          onChange={(e) => setClasses(e.target.value)}
          hint={t('Separate them with commas. An event must have all of them.')}
        />
        <div className="flex flex-wrap gap-1.5">
          {common.map(({ label, text }) => (
            <Chip key={label} selected={picked.includes(label)} onClick={() => setClasses(toggleClass(classes, label))}>
              {text}
            </Chip>
          ))}
        </div>
      </div>
      <div className="flex justify-end">
        <Button type="submit" variant="primary" size="sm">{t('Apply filters')}</Button>
      </div>
    </form>
  );
}
