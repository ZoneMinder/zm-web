import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Trans, useTranslation } from 'react-i18next';
import { Filter, RefreshCw, Search, SearchX, Sparkles, X } from 'lucide-react';

import { getEvent } from '@/api/events';
import type { SearchCitation, SearchFound, SearchStatus, SearchUnderstood } from '@/api/search';
import { AppShell } from '@/skins/AppShell';
import { Button } from '@/components/common/Button';
import { QueryState } from '@/components/common/QueryState';
import { NoPermission } from '@/features/auth/RequirePerm';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import { EventThumbnail } from '@/features/events/EventThumbnail';
import { SearchFilterForm } from '@/features/search/SearchFilterForm';
import { MAX_QUESTION, splitClasses } from '@/features/search/searchParams';
import { answerParts, matchParts } from '@/features/search/searchText';
import { useSearchPage, type SearchFilters, type SearchPageState } from '@/features/search/useSearchPage';
import { useInViewport } from '@/hooks/useInViewport';
import { ToolbarDisclosure } from '../components/ToolbarDisclosure';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

/** After this the page says why it is still waiting. */
const SLOW_MS = 5_000;
const link = 'text-accent hover:underline';

/**
 * Search events in plain words, the modern skin. One box, the filters behind
 * one button, and the results are the page (docs/DESIGN.md).
 */
export default function EventSearchPage() {
  const { t } = useTranslation();
  useDocumentTitle(t('Search'));
  const s = useSearchPage();
  const resultsRef = useRef<HTMLDivElement>(null);
  // A new key closes the filter panel once its filters are applied.
  const [applied, setApplied] = useState(0);

  if (!s.isAuthenticated) return null;

  // The control that was used goes away with the old results, so focus moves
  // to the new ones instead of falling back to the top of the page.
  const showResults = () => resultsRef.current?.focus();
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    s.submit();
  };

  const state = !s.allowed ? <NoPermissionState />
    : s.status.isPending ? <QueryState isLoading />
      : s.status.data?.on === false
        ? <SearchOff status={s.status.data} checking={s.status.isFetching} onCheck={() => void s.status.refetch()} />
        : null;

  return (
    <AppShell title={t('Search')}>
      <main className="flex-1 min-h-0 flex flex-col">
        {state ? <div className="flex-1 min-h-0 overflow-auto">{state}</div> : (
          <>
            <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 min-h-11 shrink-0 border-b border-border-subtle bg-surface">
              <form role="search" onSubmit={onSubmit} className="flex items-center gap-2 basis-full sm:basis-0 sm:flex-1 sm:max-w-2xl">
                <div className="relative flex-1 min-w-0">
                  <Search className="absolute start-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-fg-faint" aria-hidden />
                  <input
                    type="search"
                    aria-label={t('What are you looking for?')}
                    placeholder={t('What are you looking for?')}
                    maxLength={MAX_QUESTION}
                    value={s.question}
                    onChange={(e) => s.setQuestion(e.target.value)}
                    enterKeyHint="search"
                    className="w-full ps-7 pe-2 py-1 text-sm bg-surface border border-border-subtle rounded text-fg placeholder:text-fg-faint focus:outline-none focus:border-accent transition-colors"
                  />
                </div>
                <Button type="submit" variant="primary" size="sm">{t('Search')}</Button>
              </form>
              {/* zm-api takes no filter for "more like this". */}
              {!s.params.like && (
                <ToolbarDisclosure key={applied} label={t('Filters')} icon={Filter} count={s.filterCount}>
                  <SearchFilterForm
                    filters={s.filters}
                    monitors={s.monitors}
                    onApply={(next) => {
                      s.applyFilters(next);
                      setApplied((n) => n + 1);
                      showResults();
                    }}
                  />
                </ToolbarDisclosure>
              )}
            </div>
            {s.filterCount > 0 && (
              <ActiveFilters
                filters={s.filters}
                monitorName={s.monitorName}
                onDrop={(key, label) => { s.dropFilter(key, label); showResults(); }}
              />
            )}
            <div
              ref={resultsRef}
              tabIndex={-1}
              role="region"
              aria-label={t('Results')}
              className="flex-1 min-h-0 overflow-auto focus:outline-none"
            >
              {s.asked ? <Results s={s} onLeave={showResults} /> : <Hints onPick={s.submit} />}
            </div>
          </>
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

function NoPermissionState() {
  const { t } = useTranslation();
  return (
    <Notice title={t('No access')}>
      <NoPermission />
      <p>{t('Search needs the right to view events. An administrator can give it to you.')}</p>
    </Notice>
  );
}

function SearchOff({ status, checking, onCheck }: { status: SearchStatus; checking: boolean; onCheck: () => void }) {
  const { t } = useTranslation();
  return (
    <Notice title={t('Search is switched off')}>
      {status.reason
        ? <p dir="auto" className="text-fg">{status.reason}</p>
        : <p>{t('The server does not search events in plain words yet.')}</p>}
      <p>{t('To turn it on, an administrator needs to:')}</p>
      <ol className="list-decimal ps-5 space-y-2">
        <li>{t('Run the ZoneMinder database on MariaDB 11.8 or newer.')}</li>
        <li>
          <Trans>
            Run an embedding server, and set its address as <code>embed_url</code> under <code>[search]</code> in the zm-api settings.
          </Trans>
        </li>
        <li>
          <Trans>
            Add this line to <code>/etc/zm-api/zm-api.env</code> and restart zm-api:
          </Trans>
          <pre dir="ltr" className="mt-1 px-3 py-2 overflow-x-auto rounded border border-border-subtle bg-surface-2 text-fg font-mono">APP_SEARCH__ENABLED=auto</pre>
        </li>
        <li>{t('Let zm-next describe events. Search finds only events that have a description.')}</li>
      </ol>
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Button size="sm" onClick={onCheck} disabled={checking}>
          <RefreshCw size={13} aria-hidden />
          {t('Check again')}
        </Button>
        <Link to="/events" className={link}>{t('Browse all events')}</Link>
      </div>
    </Notice>
  );
}

function Hints({ onPick }: { onPick: (question: string) => void }) {
  const { t } = useTranslation();
  const examples = [
    t('a person at the front door'),
    t('a red car on the driveway'),
    t('someone carrying a parcel'),
  ];
  return (
    <Notice title={t('Describe what happened')}>
      <p>{t('Search reads the description of each event, so use your own words. For example:')}</p>
      <ul className="space-y-1">
        {examples.map((example) => (
          <li key={example}>
            <button type="button" onClick={() => onPick(example)} className={`${link} py-1 text-start`}>{example}</button>
          </li>
        ))}
      </ul>
    </Notice>
  );
}

function ActiveFilters({ filters, monitorName, onDrop }: {
  filters: SearchFilters;
  monitorName: SearchPageState['monitorName'];
  onDrop: (key: keyof SearchFilters, label?: string) => void;
}) {
  const { t } = useTranslation();
  // Wall clock in the server's zone, as typed: only the T goes.
  const shown = (local: string) => local.replace('T', ' ');
  const chips: { key: keyof SearchFilters; label?: string; text: string }[] = [];
  if (filters.monitor_id) {
    chips.push({ key: 'monitor_id', text: monitorName(filters.monitor_id) ?? t('Monitor {{id}}', { id: filters.monitor_id }) });
  }
  if (filters.from) chips.push({ key: 'from', text: t('from {{time}}', { time: shown(filters.from) }) });
  if (filters.to) chips.push({ key: 'to', text: t('until {{time}}', { time: shown(filters.to) }) });
  for (const label of splitClasses(filters.class)) chips.push({ key: 'class', label, text: label });
  return (
    <ul aria-label={t('Active filters')} className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 shrink-0 border-b border-border-subtle bg-surface">
      {chips.map(({ key, label, text }) => (
        <li key={`${key}:${label ?? ''}`}>
          <button
            type="button"
            onClick={() => onDrop(key, label)}
            aria-label={t('Remove filter: {{name}}', { name: text })}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border-subtle bg-surface-2 text-xs text-fg hover:border-border transition-colors"
          >
            {text}
            <X size={12} aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Results({ s, onLeave }: { s: SearchPageState; onLeave: () => void }) {
  const { t } = useTranslation();
  const { like, q = '' } = s.params;
  const { found } = s;
  return (
    <>
      {like && (
        <p className="flex flex-wrap gap-x-3 px-3 pt-3 text-sm text-fg">
          {t('Events like event {{id}}', { id: like })}
          <Link to="/events/$eventId" params={{ eventId: String(like) }} className={link}>
            {t('Open event {{id}}', { id: like })}
          </Link>
        </p>
      )}
      <QueryState
        isLoading={s.searching}
        loadingMessage={<Searching key={JSON.stringify(s.params)} />}
        isError={s.search.isError}
        error={s.search.error}
        onRetry={() => void s.search.refetch()}
      >
        {found && (
          <>
            <Answer found={found} />
            {found.citations.length === 0
              ? <NothingFound s={s} onLeave={onLeave} />
              : (
                <>
                  <p role="status" className="px-3 pt-3 pb-1 text-xs text-fg-dim">
                    {t('{{count}} result, best match first', { count: found.citations.length })}
                  </p>
                  <ol aria-label={t('Search results')}>
                    {found.citations.map((hit) => (
                      <Hit key={hit.event_id} hit={hit} question={q} s={s} onLeave={onLeave} />
                    ))}
                  </ol>
                </>
              )}
          </>
        )}
      </QueryState>
    </>
  );
}

/** A model on a small server can take a minute, and silence reads as broken. */
function Searching() {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return slow
    ? t('Still searching. A language model on a small server can take a minute.')
    : t('Searching…');
}

function NothingFound({ s, onLeave }: { s: SearchPageState; onLeave: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="status" className="flex flex-col items-center gap-2 py-12 px-4 text-center text-sm text-fg-dim">
      <SearchX size={20} aria-hidden />
      <p className="text-fg">{s.params.like ? t('No events like this one.') : t('No events match.')}</p>
      <p className="max-w-md">
        {s.params.like
          ? t('Search compares descriptions, and this event may not have one.')
          : t('Search finds only events that have a description. Try other words, or browse the events.')}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3 mt-1">
        {s.filterCount > 0 && (
          <Button size="sm" onClick={() => { s.clearFilters(); onLeave(); }}>{t('Search without filters')}</Button>
        )}
        <Link to="/events" className={link}>{t('Browse all events')}</Link>
      </div>
    </div>
  );
}

function Answer({ found }: { found: SearchFound }) {
  const { t } = useTranslation();
  const understood = useUnderstood(found.understood);
  const moments = new Map(found.citations.map((c) => [c.event_id, c.ts]));
  const { answer, count } = found;
  if (!answer && count == null && !understood) return null;
  return (
    <div className="px-3 pt-3 space-y-2 max-w-3xl text-sm">
      {understood && <p className="text-fg-dim">{t('Understood as: {{text}}', { text: understood })}</p>}
      {count != null && (
        <div>
          <p className="font-medium text-fg">{t('{{count}} event in total', { count })}</p>
          {/* zm-api counts by its filters; the words only pick the examples. */}
          {!understood && (
            <p className="text-xs text-fg-dim">{t('This counts every described event in the filters, whatever your words.')}</p>
          )}
        </div>
      )}
      {answer && (
        <section aria-label={t('Answer')} className="rounded border border-border-subtle bg-surface p-3 space-y-2">
          <p dir="auto" className="text-fg whitespace-pre-wrap">
            {answerParts(answer, new Set(moments.keys())).map((part, i) => ('text' in part ? part.text : (
              <Link
                key={i}
                to="/events/$eventId"
                params={{ eventId: String(part.eventId) }}
                search={{ at: moments.get(part.eventId) }}
                className="text-accent underline"
              >
                {t('Event {{id}}', { id: part.eventId })}
              </Link>
            )))}
          </p>
          <p className="text-xs text-fg-dim">{t('A language model wrote this and it can be wrong. Check the events it names.')}</p>
        </section>
      )}
    </div>
  );
}

/** What the server took from the question, in its own words or from its parts. */
function useUnderstood(understood: SearchUnderstood | null | undefined): string | null {
  const { t } = useTranslation();
  const { formatDateTime } = useDateTimeFormat();
  if (!understood || typeof understood === 'string') return understood || null;
  if (understood.text) return understood.text;
  const at = (seconds: number) => formatDateTime(new Date(seconds * 1000).toISOString());
  const { from, to, classes } = understood;
  const time = from != null && to != null ? t('from {{from}} to {{to}}', { from: at(from), to: at(to) })
    : from != null ? t('from {{time}}', { time: at(from) })
      : to != null ? t('until {{time}}', { time: at(to) }) : null;
  return [...(classes ?? []), time].filter(Boolean).join(', ') || null;
}

function Hit({ hit, question, s, onLeave }: {
  hit: SearchCitation;
  question: string;
  s: SearchPageState;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const { formatDateTime } = useDateTimeFormat();
  const ref = useRef<HTMLLIElement>(null);
  const seen = useInViewport(ref, '200px');
  // A citation does not name its monitor, so each row on screen asks for its event.
  const { data: event } = useQuery({
    queryKey: ['event', hit.event_id],
    queryFn: () => getEvent(hit.event_id),
    enabled: seen,
  });
  const time = formatDateTime(new Date(hit.ts * 1000).toISOString());
  const play = {
    to: '/events/$eventId', params: { eventId: String(hit.event_id) }, search: { at: hit.ts },
  } as const;
  return (
    <li ref={ref} className="flex gap-3 px-3 py-2 border-b border-border-subtle hover:bg-surface-2">
      <Link {...play} tabIndex={-1} aria-hidden className="block w-28 sm:w-40 shrink-0 aspect-video overflow-hidden rounded bg-black">
        <EventThumbnail
          eventId={hit.event_id}
          token={s.accessToken}
          decorative
          className="w-full h-full object-contain"
        />
      </Link>
      <div className="flex-1 min-w-0 text-sm">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <Link {...play} aria-label={t('Play event {{id}} from {{time}}', { id: hit.event_id, time })} className={`${link} font-medium`}>
            {time}
          </Link>
          <span className="text-fg-dim">
            {event && (s.monitorName(event.monitor_id) ?? t('Monitor {{id}}', { id: event.monitor_id }))}
          </span>
        </div>
        <p className="mt-0.5 text-fg break-words">
          {/* The model writes in its own language, whatever the page's. */}
          <bdi>
            {matchParts(hit.snippet, question).map((part, i) => (
              part.match ? <mark key={i} className="rounded-sm bg-accent/20 text-fg">{part.text}</mark> : part.text
            ))}
          </bdi>
        </p>
        <Link
          to="/events/search"
          search={{ like: hit.event_id }}
          onClick={onLeave}
          aria-label={t('More like this: event {{id}}', { id: hit.event_id })}
          className="inline-flex items-center gap-1 py-1 text-xs text-fg-dim hover:text-fg transition-colors"
        >
          <Sparkles size={12} aria-hidden />
          {t('More like this')}
        </Link>
      </div>
    </li>
  );
}
