import { useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ACTIVITY_RESULTS, type ActivityResult } from '@/api/activity';
import { getAllMonitors } from '@/api/monitors';
import { Button } from '@/components/common/Button';
import { Select } from '@/components/common/Select';
import { TextField } from '@/components/common/TextField';
import { useServerTimeZone } from '@/features/config/useDateTimeFormat';
import { useAllUsers } from '@/features/roles/queries';
import type { ActivityFilters } from './activityParams';
import { actionOptions, FILTER_KINDS, kindLabel, resultLabel } from './activityText';

/** The names zm-api writes for what no person did. */
const SERVICES = ['zmdc', 'retention', 'audit_log'];

/** `options`, with the current value added when it is not one of them. */
function withCurrent(options: [string, string][], value: string): [string, string][] {
  return !value || options.some(([v]) => v === value) ? options : [...options, [value, value]];
}

/** Person, action, result, object, address and time. Nothing applies until Apply. */
export function ActivityFilterForm({ filters, onApply }: {
  filters: ActivityFilters;
  onApply: (next: ActivityFilters) => void;
}) {
  const { t } = useTranslation();
  const timeZone = useServerTimeZone();
  const peopleId = useId();
  const [user, setUser] = useState(filters.user ?? '');
  const [action, setAction] = useState(filters.action ?? '');
  const [result, setResult] = useState(filters.result ?? '');
  const [kind, setKind] = useState(filters.object_kind ?? '');
  const [objectId, setObjectId] = useState(String(filters.object_id ?? ''));
  const [ip, setIp] = useState(filters.client_ip ?? '');
  const [from, setFrom] = useState(filters.from ?? '');
  const [to, setTo] = useState(filters.to ?? '');
  const backwards = from !== '' && to !== '' && from > to;

  // Only suggestions: an entry outlives the user and the monitor it names.
  const users = useAllUsers();
  const monitors = useQuery({ queryKey: ['monitors', 'all'], queryFn: () => getAllMonitors(), enabled: kind === 'monitor' });
  const accounts = users.data?.items ?? [];
  const objects: [string, string][] | null =
    kind === 'monitor' ? (monitors.data ?? []).map((m) => [String(m.id), m.name])
      : kind === 'user' ? accounts.map((u) => [String(u.id), u.username])
        : null;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (backwards) return;
    onApply({
      user, action, result: (result || undefined) as ActivityResult | undefined,
      object_kind: kind, object_id: objectId, client_ip: ip, from, to,
    });
  };

  return (
    <form onSubmit={onSubmit} aria-label={t('Activity filters')} className="space-y-3">
      <TextField
        label={t('Person')} size="sm" value={user} list={peopleId}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off"
        onChange={(e) => setUser(e.target.value)}
        hint={t('The whole user name. ZoneMinder itself acts as zmdc, retention or audit_log.')}
      />
      <datalist id={peopleId}>
        {[...accounts.map((u) => u.username), ...SERVICES].map((name) => <option key={name} value={name} />)}
      </datalist>
      <div className="grid grid-cols-2 gap-3">
        <Select label={t('Action')} size="sm" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">{t('All')}</option>
          {withCurrent(actionOptions(t), action).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </Select>
        <Select label={t('Result')} size="sm" value={result} onChange={(e) => setResult(e.target.value as ActivityResult | '')}>
          <option value="">{t('All')}</option>
          {ACTIVITY_RESULTS.map((v) => <option key={v} value={v}>{resultLabel(t, v)}</option>)}
        </Select>
        <Select label={t('Object')} size="sm" value={kind} onChange={(e) => { setKind(e.target.value); setObjectId(''); }}>
          <option value="">{t('All')}</option>
          {withCurrent(FILTER_KINDS.map((k) => [k, kindLabel(t, k)]), kind).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </Select>
        {kind && (objects ? (
          <Select label={t('Which one')} size="sm" value={objectId} onChange={(e) => setObjectId(e.target.value)}>
            <option value="">{t('All')}</option>
            {withCurrent(objects, objectId).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </Select>
        ) : (
          <TextField
            label={t('Which one')} size="sm" value={objectId}
            autoCapitalize="none" autoCorrect="off" spellCheck={false}
            onChange={(e) => setObjectId(e.target.value)}
            hint={kind === 'setting' || kind === 'daemon' ? t('Its name') : t('Its number')}
          />
        ))}
      </div>
      <TextField
        label={t('IP address')} size="sm" value={ip} dir="ltr"
        autoCapitalize="none" autoCorrect="off" spellCheck={false}
        onChange={(e) => setIp(e.target.value)}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <TextField label={t('From')} type="datetime-local" size="sm" value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextField
          label={t('To')} type="datetime-local" size="sm" value={to} onChange={(e) => setTo(e.target.value)}
          error={backwards ? t('To is before From.') : undefined}
        />
      </div>
      {timeZone && <p className="text-label text-fg-dim">{t('Times are in the server time zone, {{zone}}.', { zone: timeZone })}</p>}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" size="sm">{t('Apply filters')}</Button>
      </div>
    </form>
  );
}
