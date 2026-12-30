import { useId, useRef, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import {
  AlertTriangle, Ban, ChevronLeft, ChevronRight, CircleHelp, CircleX, Download, Filter, Inbox, RefreshCw, X, type LucideIcon,
} from 'lucide-react';

import type { ActivityEntry, ActivityResult } from '@/api/activity';
import { apiErrorMessage } from '@/api/client';
import { AppShell } from '@/skins/AppShell';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { QueryState } from '@/components/common/QueryState';
import type { Tone } from '@/components/common/styles';
import { ActivityFilterForm } from '@/features/activity/ActivityFilterForm';
import type { ActivityFilters, ActivityParams } from '@/features/activity/activityParams';
import {
  actionOptions, credentialLabel, describeEntry, detailLines, fieldLabel, kindLabel, resultLabel, showValue, whoText,
} from '@/features/activity/activityText';
import { useActivityPage, type ActivityPageState } from '@/features/activity/useActivityPage';
import { NoPermission } from '@/features/auth/RequirePerm';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import { ToolbarDisclosure } from '../components/ToolbarDisclosure';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

/**
 * Who did what, the modern skin: zm-api's audit log, newest first. One line
 * for each entry, which opens to the old and new values. Done is the normal
 * case and stays quiet; every other result has an icon and a word.
 */
export default function ActivityPage() {
  const { t } = useTranslation();
  useDocumentTitle(t('Activity'));
  const s = useActivityPage();
  const listRef = useRef<HTMLDivElement>(null);
  // A new key closes the filter panel once its filters are applied.
  const [applied, setApplied] = useState(0);

  if (!s.isAuthenticated) return null;

  // The control that was used can go away with the old entries, so focus
  // moves to the new ones instead of falling back to the top of the page.
  const showEntries = () => {
    if (listRef.current) listRef.current.scrollTop = 0;
    listRef.current?.focus();
  };

  if (!s.allowed || s.missing) {
    return (
      <AppShell title={t('Activity')}>
        <main className="flex-1 min-h-0 overflow-auto">
          {s.allowed ? (
            <Notice title={t('No activity log on this server')}>
              <p>{t('The activity log shows who changed what, and when. This zm-api does not keep one yet. A newer zm-api does.')}</p>
            </Notice>
          ) : (
            <Notice title={t('No access')}>
              <NoPermission />
              <p>{t('The activity log is for administrators, who may edit the system.')}</p>
            </Notice>
          )}
        </main>
      </AppShell>
    );
  }

  const quick: [ActivityResult | undefined, string][] = [
    [undefined, t('All')], ['denied', resultLabel(t, 'denied')], ['failed', resultLabel(t, 'failed')],
  ];
  const { data } = s.list;

  return (
    <AppShell title={t('Activity')}>
      <main className="flex-1 min-h-0 flex flex-col">
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 min-h-11 shrink-0 border-b border-border-subtle bg-surface">
          <ToolbarDisclosure key={applied} label={t('Filters')} icon={Filter} count={s.active.length}>
            <ActivityFilterForm
              filters={s.filters}
              onApply={(next) => {
                s.applyFilters(next);
                setApplied((n) => n + 1);
                showEntries();
              }}
            />
          </ToolbarDisclosure>
          <div role="group" aria-label={t('Result')} className="flex items-center gap-0.5 rounded border border-border-subtle p-0.5">
            {quick.map(([value, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={s.params.result === value}
                onClick={() => s.applyFilters({ ...s.filters, result: value })}
                className={clsx(
                  'px-2 py-0.5 rounded text-xs transition-colors',
                  s.params.result === value ? 'bg-accent/15 text-accent' : 'text-fg-dim hover:text-fg',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="ms-auto flex items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => s.download.mutate()} disabled={s.download.isPending}>
              <Download size={14} aria-hidden />
              {s.download.isPending ? t('Downloading…') : t('Download CSV')}
            </Button>
            <Button size="sm" variant="ghost" icon onClick={() => void s.list.refetch()} disabled={s.list.isFetching} aria-label={t('Refresh')} title={t('Refresh')}>
              <RefreshCw size={14} className={s.list.isFetching ? 'animate-spin' : undefined} aria-hidden />
            </Button>
          </div>
        </div>
        {s.download.isError && (
          <p role="alert" className="px-3 py-1.5 shrink-0 border-b border-border-subtle text-xs text-danger">
            {t('The download failed.')} {apiErrorMessage(s.download.error)}
          </p>
        )}
        {s.active.length > 0 && <ActiveFilters s={s} onDrop={(key) => { s.dropFilter(key); showEntries(); }} />}
        <div
          ref={listRef}
          tabIndex={-1}
          role="region"
          aria-label={t('Entries')}
          className="flex-1 min-h-0 overflow-auto focus:outline-none"
          data-visual-mask
        >
          <QueryState isLoading={s.list.isPending} isError={s.list.isError} error={s.list.error} onRetry={() => void s.list.refetch()}>
            {s.entries.length === 0 ? <NoEntries s={s} onLeave={showEntries} /> : (
              <ol aria-label={t('Activity')}>
                {s.entries.map((entry) => <Entry key={entry.id} entry={entry} filters={s.filters} onLeave={showEntries} />)}
              </ol>
            )}
          </QueryState>
        </div>
        {data && data.total > 0 && (
          <div className="flex items-center gap-3 px-3 py-2 shrink-0 border-t border-border-subtle bg-surface text-xs text-fg-dim" data-visual-mask>
            <span role="status">{t('{{count}} entry', { count: data.total })}</span>
            {data.last_page > 1 && (
              <nav aria-label={t('Pages')} className="ms-auto flex items-center gap-2">
                <span className="tabular-nums">{t('Page {{page}} of {{total}}', { page: data.current_page, total: data.last_page })}</span>
                <Button size="sm" icon disabled={data.current_page <= 1} onClick={() => { s.goToPage(data.current_page - 1); showEntries(); }} aria-label={t('Previous page')}>
                  <ChevronLeft size={14} className="rtl:-scale-x-100" aria-hidden />
                </Button>
                <Button size="sm" icon disabled={data.current_page >= data.last_page} onClick={() => { s.goToPage(data.current_page + 1); showEntries(); }} aria-label={t('Next page')}>
                  <ChevronRight size={14} className="rtl:-scale-x-100" aria-hidden />
                </Button>
              </nav>
            )}
          </div>
        )}
      </main>
    </AppShell>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="max-w-2xl mx-auto px-4 py-10 space-y-3 text-sm text-fg-muted">
      <h2 className="text-base font-medium text-fg">{title}</h2>
      {children}
    </div>
  );
}

function NoEntries({ s, onLeave }: { s: ActivityPageState; onLeave: () => void }) {
  const { t } = useTranslation();
  const past = (s.list.data?.total ?? 0) > 0;
  const filtered = s.active.length > 0;
  return (
    <div role="status" className="flex flex-col items-center gap-2 py-12 px-4 text-center text-sm text-fg-dim">
      <Inbox size={20} aria-hidden />
      <p className="text-fg">
        {past ? t('There are no entries this far back.')
          : filtered ? t('No entries match these filters.')
            : t('Nothing is recorded yet.')}
      </p>
      {!past && !filtered && (
        <p className="max-w-md">{t('zm-api adds an entry when someone signs in, changes something or downloads a recording. If this stays empty, the log may be switched off in the zm-api settings.')}</p>
      )}
      {(past || filtered) && (
        <Button size="sm" onClick={() => { if (past) s.goToPage(1); else s.clearFilters(); onLeave(); }}>
          {past ? t('Go to the first page') : t('Remove all filters')}
        </Button>
      )}
    </div>
  );
}

function ActiveFilters({ s, onDrop }: { s: ActivityPageState; onDrop: (key: keyof ActivityFilters) => void }) {
  const { t } = useTranslation();
  // Wall clock in the server's zone, as typed: only the T goes.
  const shown = (local = '') => local.replace('T', ' ');
  const { params, entries } = s;
  const text = (key: keyof ActivityFilters): string => {
    switch (key) {
      case 'action': return actionOptions(t).find(([v]) => v === params.action)?.[1] ?? params.action!;
      case 'result': return resultLabel(t, params.result!);
      case 'object_kind': {
        const kind = kindLabel(t, params.object_kind!);
        if (params.object_id === undefined) return kind;
        // Newest first, so this is the name it has now or had last.
        const name = entries.find((e) => e.object_kind === params.object_kind && e.object_id === String(params.object_id))?.object_name;
        return `${kind} ${name ?? params.object_id}`;
      }
      case 'from': return t('from {{time}}', { time: shown(params.from) });
      case 'to': return t('until {{time}}', { time: shown(params.to) });
      default: return String(params[key]);
    }
  };
  return (
    <ul aria-label={t('Active filters')} className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 shrink-0 border-b border-border-subtle bg-surface">
      {s.active.map((key) => (
        <li key={key}>
          <button
            type="button"
            onClick={() => onDrop(key)}
            aria-label={t('Remove filter: {{name}}', { name: text(key) })}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border-subtle bg-surface-2 text-xs text-fg hover:border-border transition-colors"
          >
            <bdi>{text(key)}</bdi>
            <X size={12} aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The results that need a mark. Done has none. */
const MARKS: Record<string, { tone: Tone; icon: LucideIcon }> = {
  denied: { tone: 'warn', icon: Ban },
  failed: { tone: 'danger', icon: CircleX },
  partial: { tone: 'warn', icon: AlertTriangle },
};
const OTHER_MARK = { tone: 'neutral', icon: CircleHelp } as const;

function Entry({ entry, filters, onLeave }: { entry: ActivityEntry; filters: ActivityFilters; onLeave: () => void }) {
  const { t } = useTranslation();
  const { formatDateTime } = useDateTimeFormat();
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const mark = entry.result === 'success' ? null : MARKS[entry.result] ?? OTHER_MARK;
  return (
    <li className="border-b border-border-subtle">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={open ? detailId : undefined}
        className="w-full flex gap-3 px-3 py-1.5 text-start text-sm hover:bg-surface-2 [--focus-offset:-2px] transition-colors"
      >
        <ChevronRight size={14} className={clsx('mt-1 shrink-0 text-fg-dim transition-transform', open ? 'rotate-90' : 'rtl:-scale-x-100')} aria-hidden />
        {/* On a phone the time has its own line above the sentence. */}
        <span className="flex-1 min-w-0 flex flex-col sm:flex-row gap-x-3">
          <time dateTime={entry.time} className="w-44 shrink-0 font-mono text-xs leading-5 tabular-nums text-fg-dim">{formatDateTime(entry.time)}</time>
          <span className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1">
            {/* A sentence with no translation yet is English on a right to left
                page. There it would show the names in the wrong order. */}
            <span dir="auto" className="min-w-0 break-words text-fg-muted">
              {describeEntry(t, entry).map((part, i) => (
                part.name ? <bdi key={i} className="font-medium text-fg">{part.text}</bdi> : part.text
              ))}
            </span>
            {mark && (
              <Badge tone={mark.tone}>
                <mark.icon size={12} aria-hidden />
                {resultLabel(t, entry.result)}
              </Badge>
            )}
          </span>
        </span>
      </button>
      {open && <EntryDetail id={detailId} entry={entry} filters={filters} onLeave={onLeave} />}
    </li>
  );
}

function EntryDetail({ id, entry, filters, onLeave }: {
  id: string;
  entry: ActivityEntry;
  filters: ActivityFilters;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const { formatDateTime } = useDateTimeFormat();
  const { user_name: user, object_id: objectId, client_ip: ip } = entry;
  const objectName = entry.object_name ?? objectId;
  const only = (name: string, add: ActivityFilters) => (
    <Link
      to="/activity"
      search={{ ...filters, ...add } satisfies ActivityParams}
      onClick={onLeave}
      aria-label={`${t('Show only this')}: ${name}`}
      className="inline-block ms-3 text-accent hover:underline"
    >
      {t('Show only this')}
    </Link>
  );
  return (
    <div id={id} className="ps-8 pe-3 pb-3 space-y-3 text-sm">
      {entry.changes.length > 0 && <Changes entry={entry} />}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <Fact label={t('Person')}>
          <bdi>{whoText(t, entry)}</bdi>
          {user && only(user, { user })}
        </Fact>
        {entry.credential && <Fact label={t('Access')}>{credentialLabel(t, entry.credential)}</Fact>}
        {ip && <Fact label={t('IP address')}><bdi className="font-mono text-xs">{ip}</bdi>{only(ip, { client_ip: ip })}</Fact>}
        {objectId && (
          <Fact label={t('Object')}>
            {kindLabel(t, entry.object_kind)} <bdi>{objectName}</bdi>
            {entry.object_name && entry.object_name !== objectId && <> <bdi className="font-mono text-xs text-fg-dim">({objectId})</bdi></>}
            {only(objectName!, { object_kind: entry.object_kind, object_id: /^[1-9]\d*$/.test(objectId) ? Number(objectId) : objectId })}
          </Fact>
        )}
        <Fact label={t('Result')}>
          {resultLabel(t, entry.result)}
          {entry.status != null && <> <span className="font-mono text-xs text-fg-dim">({entry.status})</span></>}
        </Fact>
        {detailLines(t, entry.details, formatDateTime).map(([label, value]) => <Fact key={label} label={label}><bdi>{value}</bdi></Fact>)}
        {entry.server_id != null && <Fact label={t('Server')}>{entry.server_id}</Fact>}
        <Fact label={t('Action')}><bdi className="font-mono text-xs">{entry.action}</bdi></Fact>
      </dl>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-fg-dim">{label}</dt>
      <dd className="min-w-0 break-words text-fg">{children}</dd>
    </>
  );
}

function Changes({ entry }: { entry: ActivityEntry }) {
  const { t } = useTranslation();
  const { changes } = entry;
  // Something added has no old values, and something deleted no new ones.
  const sides = entry.action.endsWith('.create') ? (['new'] as const)
    : entry.action.endsWith('.delete') ? (['old'] as const)
      : (['old', 'new'] as const);
  const heads = sides.length === 1 ? [t('Value')] : [t('Before'), t('After')];
  const hidden = (c: ActivityEntry['changes'][number]) => c.masked && c.old == null && c.new == null;
  const cell = 'py-1 pe-3 text-start align-top';
  return (
    <div className="overflow-x-auto">
      <table aria-label={t('Changed fields')} className="text-sm">
        <thead>
          <tr className="text-xs text-fg-dim">
            {[t('Field'), ...heads].map((head) => <th key={head} scope="col" className={clsx(cell, 'font-normal')}>{head}</th>)}
          </tr>
        </thead>
        <tbody>
          {changes.map((change) => {
            const label = fieldLabel(t, entry.object_kind, change.field);
            return (
              <tr key={change.field} className="border-t border-border-subtle">
                <th scope="row" className={clsx(cell, 'font-normal text-fg')}>
                  {label}
                  {label !== change.field && <bdi className="block font-mono text-xs text-fg-dim">{change.field}</bdi>}
                </th>
                {hidden(change) ? (
                  <td colSpan={sides.length} className={clsx(cell, 'text-fg-muted')}>
                    {sides.length === 1 ? t('Value not shown') : t('Changed, value not shown')}
                  </td>
                ) : sides.map((side) => (
                  <td key={side} className={clsx(cell, 'min-w-28 max-w-md wrap-anywhere font-mono text-xs leading-5', change[side] == null || change[side] === '' ? 'text-fg-dim' : 'text-fg')}>
                    <bdi>{showValue(t, change[side])}</bdi>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {changes.some((c) => c.masked && !hidden(c)) && (
        <p className="pt-1 text-xs text-fg-dim">{t('*** stands for a part that is not shown.')}</p>
      )}
    </div>
  );
}
