import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { Select } from '@/components/common/Select';
import { TextField } from '@/components/common/TextField';
import { useServerTimeZone } from '@/features/config/useDateTimeFormat';
import type { Monitor } from '@/types';
import type { SharedFilters } from './useResultsPage';

/** Monitor and time, for every kind of result. They apply together. */
export function ResultFilterForm({ filters, monitors, onApply }: {
  filters: SharedFilters;
  monitors: Monitor[];
  onApply: (next: SharedFilters) => void;
}) {
  const { t } = useTranslation();
  const timeZone = useServerTimeZone();
  const [monitorId, setMonitorId] = useState(filters.monitor_id);
  const [from, setFrom] = useState(filters.from ?? '');
  const [to, setTo] = useState(filters.to ?? '');
  const backwards = from !== '' && to !== '' && from > to;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!backwards) onApply({ monitor_id: monitorId, from: from || undefined, to: to || undefined });
  };

  return (
    <form onSubmit={onSubmit} aria-label={t('Filters')} className="space-y-3">
      <Select
        label={t('Monitor')} size="sm" value={monitorId ?? ''}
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
      <div className="flex justify-end">
        <Button type="submit" variant="primary" size="sm">{t('Apply filters')}</Button>
      </div>
    </form>
  );
}
