import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { ChevronLeft, ChevronRight, Filter, RefreshCw, Search, SearchX, X } from 'lucide-react';

import type { PlateMatch } from '@/api/results';
import { AppShell } from '@/skins/AppShell';
import { Button } from '@/components/common/Button';
import { Chip } from '@/components/common/Chip';
import { QueryState } from '@/components/common/QueryState';
import { iconButtonClasses } from '@/components/common/styles';
import { NoPermission } from '@/features/auth/RequirePerm';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import { rowClickHandlers } from '@/features/events/rowClick';
import { PlateText, RatingBadge, ReviewText, SpeedText } from '@/features/results/ResultCells';
import { ResultFilterForm } from '@/features/results/ResultFilterForm';
import { MAX_NAME, MAX_PLATE, cleanPlate, RESULT_KINDS, splitRatings, type ResultKind } from '@/features/results/resultsParams';
import { useDirectionText, useLabelText } from '@/features/results/resultText';
import { regionSpeedUnit } from '@/features/results/speed';
import { useResultsPage, type ResultsFound, type ResultsPageState } from '@/features/results/useResultsPage';
import { useMirroredState } from '@/hooks/useMirroredState';
import { useUiStore, type SpeedUnit } from '@/stores/ui';
import { ToolbarDisclosure } from '../components/ToolbarDisclosure';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

/** After this the page says why it is still waiting. */
const SLOW_MS = 5_000;
const link = 'text-accent hover:underline';
const field = 'px-2 py-1 text-sm bg-surface border border-border-subtle rounded text-fg placeholder:text-fg-faint focus:outline-none focus:border-accent transition-colors';

/**
 * Plates, speeds, faces and reviews, the modern skin. One line picks the kind
 * and searches it; the table is the page (docs/DESIGN.md).
 */
export default function EventResultsPage() {
  const { t } = useTranslation();
  // Never what was searched for: a title ends up in the browser's history.
  useDocumentTitle(t('Findings'));
  const s = useResultsPage();
  const listRef = useRef<HTMLDivElement>(null);
  const [applied, setApplied] = useState(0);

  if (!s.isAuthenticated) return null;

  // The control that was used can go away with the old rows, so focus moves
  // to the new ones instead of falling back to the top of the page.
  const showList = () => listRef.current?.focus();

  const state = !s.allowed ? <NoPermissionState />
    : s.status.isPending ? <QueryState isLoading />
      : s.status.isError ? (
        <QueryState isLoading={false} isError error={s.status.error} onRetry={() => void s.status.refetch()} />
      ) : !s.status.data ? <NotOnThisServer /> : null;

  const shared = { monitor_id: s.params.monitor_id, from: s.params.from, to: s.params.to };

  return (
    <AppShell title={t('Findings')}>
      <main className="flex-1 min-h-0 flex flex-col">
        {state ? <div className="flex-1 min-h-0 overflow-auto">{state}</div> : (
          <>
            <div className="relative flex flex-wrap items-center gap-2 px-3 py-1.5 min-h-11 shrink-0 border-b border-border-subtle bg-surface">
              <Kinds s={s} />
              <ToolbarDisclosure
                key={applied} label={t('Filters')} icon={Filter}
                count={Object.values(shared).filter((v) => v !== undefined).length}
                // Its panel is wider than the room beside the button on a phone.
                className="max-sm:static"
              >
                <ResultFilterForm
                  filters={shared}
                  monitors={s.monitors}
                  onApply={(next) => {
                    s.setFilters(next);
                    setApplied((n) => n + 1);
                    showList();
                  }}
                />
              </ToolbarDisclosure>
              {/* A new key starts the box over from what the page shows. */}
              {s.kind === 'plates' && <PlateSearch key={s.plate ? `${s.plate.match}:${s.plate.text}` : ''} s={s} onSearch={showList} />}
              {s.kind === 'faces' && <NameSearch s={s} onSearch={showList} />}
              <QuickFilters s={s} />
              <span className="ms-auto" />
              {s.kind === 'speeds' && <UnitPicker />}
              <button
                type="button"
                onClick={() => void s.results.refetch()}
                disabled={s.results.isFetching}
                aria-label={t('Refresh')}
                title={t('Refresh')}
                className={iconButtonClasses('ghost', 'sm')}
              >
                <RefreshCw size={14} className={s.results.isFetching ? 'animate-spin' : undefined} aria-hidden />
              </button>
            </div>
            <ActiveFilters s={s} onDrop={showList} />
            <div
              ref={listRef}
              tabIndex={-1}
              role="region"
              aria-label={t('Results')}
              aria-busy={s.results.isFetching}
              className="flex-1 min-h-0 overflow-auto focus:outline-none"
            >
              <QueryState
                isLoading={s.results.isPending}
                loadingMessage={<Waiting key={s.kind} />}
                isError={s.results.isError}
                error={s.results.error}
                onRetry={() => void s.results.refetch()}
              >
                {s.found && (s.found.page.items.length === 0
                  ? <Nothing s={s} found={s.found} onLeave={showList} />
                  : <Table s={s} found={s.found} />)}
              </QueryState>
            </div>
            <StatusBar s={s} onTurn={showList} />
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
      <p>{t('Findings need the right to view events. An administrator can give it to you.')}</p>
    </Notice>
  );
}

function NotOnThisServer() {
  const { t } = useTranslation();
  return (
    <Notice title={t('This server keeps no findings')}>
      <p>{t('Number plates, speeds, faces and reviews need a newer zm-api.')}</p>
      <Link to="/events" className={link}>{t('Browse all events')}</Link>
    </Notice>
  );
}

function useKindLabels(): Record<ResultKind, string> {
  const { t } = useTranslation();
  return { plates: t('Plates'), speeds: t('Speeds'), faces: t('Faces'), reviews: t('Reviews') };
}

function Kinds({ s }: { s: ResultsPageState }) {
  const { t } = useTranslation();
  const labels = useKindLabels();
  return (
    <nav aria-label={t('Kind of finding')} className="flex items-center gap-0.5 rounded border border-border-subtle p-0.5">
      {RESULT_KINDS.map((kind) => (
        <Link
          key={kind}
          to="/events/results"
          search={s.paramsFor(kind)}
          aria-current={s.kind === kind ? 'page' : undefined}
          className={clsx(
            'px-2 py-0.5 rounded text-xs transition-colors',
            s.kind === kind ? 'bg-accent/15 text-accent' : 'text-fg-dim hover:text-fg',
          )}
        >
          {labels[kind]}
        </Link>
      ))}
    </nav>
  );
}

/**
 * A box for a plate or a name. The browser must not remember or spell check
 * what goes in: some spell checkers send the text to a server.
 */
const PRIVATE_INPUT = { autoComplete: 'off', autoCorrect: 'off', spellCheck: false } as const;

function PlateSearch({ s, onSearch }: { s: ResultsPageState; onSearch: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState(s.plate?.text ?? '');
  const [match, setMatch] = useState<PlateMatch>(s.plate?.match ?? 'partial');
  const [error, setError] = useState<string>();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = cleanPlate(text);
    if (text.trim() !== '' && clean === '') return setError(t('Type letters or digits.'));
    if (clean.length > MAX_PLATE) return setError(t('A plate has {{max}} letters and digits at most.', { max: MAX_PLATE }));
    setError(undefined);
    s.searchPlate(text, match);
    onSearch();
  };

  return (
    <form role="search" onSubmit={onSubmit} autoComplete="off" className="flex flex-wrap items-center gap-2 basis-full sm:basis-auto">
      <SearchBox
        label={t('Number plate')} value={text} onChange={(next) => { setText(next); setError(undefined); }}
        maxLength={32} autoCapitalize="characters" dir={text ? 'ltr' : undefined} invalid={error !== undefined}
        describedBy={error ? 'plate-error' : undefined}
      />
      <select
        aria-label={t('How to compare')}
        value={match}
        onChange={(e) => setMatch(e.target.value as PlateMatch)}
        className={clsx(field, 'cursor-pointer')}
      >
        <option value="partial">{t('Any part')}</option>
        <option value="exact">{t('Whole plate')}</option>
        <option value="similar">{t('One wrong character')}</option>
      </select>
      <Button type="submit" variant="primary" size="sm">{t('Search')}</Button>
      {error && <p id="plate-error" role="alert" className="text-label text-danger">{error}</p>}
    </form>
  );
}

function NameSearch({ s, onSearch }: { s: ResultsPageState; onSearch: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useMirroredState(s.name);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    s.searchName(text);
    onSearch();
  };
  return (
    <form role="search" onSubmit={onSubmit} autoComplete="off" className="flex items-center gap-2 basis-full sm:basis-auto">
      <SearchBox label={t('Whole name')} value={text} onChange={setText} maxLength={MAX_NAME} />
      <Button type="submit" variant="primary" size="sm">{t('Search')}</Button>
    </form>
  );
}

function SearchBox({ label, value, onChange, maxLength, autoCapitalize, dir, invalid, describedBy }: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  maxLength: number;
  autoCapitalize?: 'characters';
  dir?: 'ltr';
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <div className="relative flex-1 min-w-32 sm:flex-none sm:w-44">
      <Search className="absolute start-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-fg-faint" aria-hidden />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoCapitalize={autoCapitalize}
        dir={dir}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        enterKeyHint="search"
        {...PRIVATE_INPUT}
        className={clsx(field, 'w-full ps-7')}
      />
    </div>
  );
}

function QuickFilters({ s }: { s: ResultsPageState }) {
  const { t } = useTranslation();
  if (s.kind === 'plates') {
    return (
      <Chip selected={!!s.params.watchlisted} onClick={() => s.setFilters({ watchlisted: s.params.watchlisted ? undefined : true })}>
        {t('On the watchlist')}
      </Chip>
    );
  }
  if (s.kind === 'speeds') {
    return (
      <Chip selected={!!s.params.over_limit} onClick={() => s.setFilters({ over_limit: s.params.over_limit ? undefined : true })}>
        {t('Over the limit')}
      </Chip>
    );
  }
  if (s.kind === 'reviews') {
    const picked = splitRatings(s.params.rating);
    return [
      { rating: 'urgent' as const, text: t('Urgent') },
      { rating: 'unusual' as const, text: t('Unusual') },
    ].map(({ rating, text }) => (
      <Chip
        key={rating}
        selected={picked.includes(rating)}
        onClick={() => s.setFilters({
          rating: (picked.includes(rating) ? picked.filter((r) => r !== rating) : [...picked, rating]).join(','),
        })}
      >
        {text}
      </Chip>
    ));
  }
  return null;
}

function UnitPicker() {
  const { t } = useTranslation();
  const unit = useUiStore((state) => state.speedUnit);
  const setUnit = useUiStore((state) => state.setSpeedUnit);
  const names: Record<SpeedUnit, string> = { kmh: t('km/h'), mph: t('mph') };
  return (
    <label className="flex items-center gap-1.5 text-xs text-fg-dim">
      {t('Unit')}
      <select
        value={unit ?? ''}
        onChange={(e) => setUnit((e.target.value || null) as SpeedUnit | null)}
        className={clsx(field, 'cursor-pointer')}
      >
        <option value="">{t('Automatic ({{unit}})', { unit: names[regionSpeedUnit()] })}</option>
        <option value="kmh">{names.kmh}</option>
        <option value="mph">{names.mph}</option>
      </select>
    </label>
  );
}

/** Everything that narrows the list and is not a pressed button above it. */
function ActiveFilters({ s, onDrop }: { s: ResultsPageState; onDrop: () => void }) {
  const { t } = useTranslation();
  const { monitor_id, from, to } = s.params;
  // Wall clock in the server's zone, as typed: only the T goes.
  const shown = (local: string) => local.replace('T', ' ');
  const chips: { key: string; text: string; drop: () => void }[] = [];
  if (s.kind === 'plates' && s.plate) {
    const { text: plate, match } = s.plate;
    chips.push({
      key: 'plate',
      text: match === 'exact' ? t('whole plate {{plate}}', { plate })
        : match === 'partial' ? t('plate with {{plate}} in it', { plate })
          : t('plate {{plate}}, one character may differ', { plate }),
      drop: () => s.searchPlate('', match),
    });
  }
  if (s.kind === 'faces' && s.name) chips.push({ key: 'name', text: s.name, drop: () => s.searchName('') });
  if (monitor_id) {
    chips.push({
      key: 'monitor',
      text: s.monitorName(monitor_id) ?? t('Monitor {{id}}', { id: monitor_id }),
      drop: () => s.setFilters({ monitor_id: undefined }),
    });
  }
  if (from) chips.push({ key: 'from', text: t('from {{time}}', { time: shown(from) }), drop: () => s.setFilters({ from: undefined }) });
  if (to) chips.push({ key: 'to', text: t('until {{time}}', { time: shown(to) }), drop: () => s.setFilters({ to: undefined }) });
  if (chips.length === 0) return null;
  return (
    <ul aria-label={t('Active filters')} className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 shrink-0 border-b border-border-subtle bg-surface">
      {chips.map(({ key, text, drop }) => (
        <li key={key}>
          <button
            type="button"
            onClick={() => { drop(); onDrop(); }}
            aria-label={t('Remove filter: {{name}}', { name: text })}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border-subtle bg-surface-2 text-xs text-fg hover:border-border transition-colors"
          >
            <bdi>{text}</bdi>
            <X size={12} aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Waiting() {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return slow ? t('Still loading. A long list takes a while. A monitor or a time makes it shorter.') : t('Loading…');
}

function Nothing({ s, found, onLeave }: { s: ResultsPageState; found: ResultsFound; onLeave: () => void }) {
  const { t } = useTranslation();
  let title: string;
  let why: string;
  let action: ReactNode = null;
  if (found.page.total > 0) {
    title = t('This page is empty.');
    why = t('The list has become shorter.');
    action = <Button size="sm" onClick={() => { s.setPage(1); onLeave(); }}>{t('First page')}</Button>;
  } else if (s.filtered) {
    title = t('Nothing matches.');
    why = t('Try fewer filters.');
    if (found.kind === 'plates' && s.plate && s.plate.match !== 'similar') {
      why = t('A camera can mistake one character for another, such as 8 for B.');
    }
    if (found.kind === 'faces' && s.name) why = t('Type the whole name, as the person was enrolled.');
    action = (
      <>
        {found.kind === 'plates' && s.plate && s.plate.match !== 'similar' && (
          <Button size="sm" onClick={() => { s.searchPlate(s.plate!.text, 'similar'); onLeave(); }}>
            {t('Allow one wrong character')}
          </Button>
        )}
        <Button size="sm" onClick={() => { s.clearFilters(); onLeave(); }}>{t('Show everything')}</Button>
      </>
    );
  } else {
    switch (found.kind) {
      case 'plates':
        title = t('No plates yet.');
        why = t('They appear once zm-next reads number plates on a monitor.');
        break;
      case 'speeds':
        title = t('No speeds yet.');
        why = t('They appear once zm-next measures speeds on a monitor.');
        break;
      case 'faces':
        title = t('No faces yet.');
        why = t('They appear once zm-next recognises someone you enrolled. Strangers are never listed.');
        break;
      case 'reviews':
        title = t('No reviews yet.');
        why = t('They appear once zm-next has a vision model describe events.');
        break;
    }
  }
  return (
    <div role="status" className="flex flex-col items-center gap-2 py-12 px-4 text-center text-sm text-fg-dim">
      <SearchX size={20} aria-hidden />
      <p className="text-fg">{title}</p>
      <p className="max-w-md">{why}</p>
      {action && <div className="flex flex-wrap items-center justify-center gap-3 mt-1">{action}</div>}
    </div>
  );
}

function StatusBar({ s, onTurn }: { s: ResultsPageState; onTurn: () => void }) {
  const { t } = useTranslation();
  const page = s.found?.page;
  const note = {
    plates: t('A plate you search for is not kept in the address bar or in the history. A reload clears it.'),
    faces: t('A name you search for is not kept in the address bar or in the history. A reload clears it.'),
    speeds: t('A speed is a measurement with a margin, not legal evidence.'),
    reviews: t('A vision model wrote these texts and they can be wrong.'),
  }[s.kind];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 min-h-9 shrink-0 border-t border-border-subtle bg-surface text-xs text-fg-dim">
      {page && page.total > 0 && (
        <span role="status">{t('{{total}} in the list, newest first', { total: page.total })}</span>
      )}
      <span>{note}</span>
      {page && page.last_page > 1 && (
        <nav aria-label={t('Pages')} className="ms-auto flex items-center gap-2">
          <span className="tabular-nums">{t('Page {{page}} of {{pages}}', { page: page.current_page, pages: page.last_page })}</span>
          <button
            type="button" aria-label={t('Previous page')} disabled={page.current_page <= 1}
            onClick={() => { s.setPage(page.current_page - 1); onTurn(); }}
            className={iconButtonClasses('secondary', 'sm')}
          >
            <ChevronLeft size={14} className="rtl:-scale-x-100" aria-hidden />
          </button>
          <button
            type="button" aria-label={t('Next page')} disabled={page.current_page >= page.last_page}
            onClick={() => { s.setPage(page.current_page + 1); onTurn(); }}
            className={iconButtonClasses('secondary', 'sm')}
          >
            <ChevronRight size={14} className="rtl:-scale-x-100" aria-hidden />
          </button>
        </nav>
      )}
    </div>
  );
}

function Table({ s, found }: { s: ResultsPageState; found: ResultsFound }) {
  const { t, i18n } = useTranslation();
  const labelText = useLabelText();
  const directionText = useDirectionText();
  const percent = (part: number) => new Intl.NumberFormat(i18n.resolvedLanguage, { style: 'percent' }).format(part);
  const kinds = useKindLabels();
  const vehicle = (label: string, direction: string) => (
    [label && labelText(label), directionText(direction)].filter(Boolean).join(', ')
  );
  const heads = {
    plates: [t('Plate'), t('Certainty'), t('Vehicle')],
    speeds: [t('Speed'), t('Vehicle')],
    faces: [t('Name'), t('Likeness')],
    reviews: [t('Rating'), t('Text')],
  }[found.kind];

  return (
    // A narrow screen stacks the cells of a row, and `display` would take the
    // table's meaning away from a screen reader, so the roles say it.
    <table role="table" aria-label={kinds[found.kind]} className="block w-full text-sm sm:table">
      <thead role="rowgroup" className="hidden sm:table-header-group sm:sticky sm:top-0 z-10 bg-surface">
        <tr role="row" className="border-b border-border-subtle">
          {[t('Time'), t('Monitor'), ...heads].map((head) => (
            <th key={head} role="columnheader" scope="col" className="px-3 py-2 text-start text-xs font-medium text-fg-dim whitespace-nowrap">{head}</th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block sm:table-row-group">
        {found.kind === 'plates' && found.page.items.map((pass) => (
          <Row key={pass.id} s={s} result={pass} from={pass.first_seen_at}>
            <Cell className="sm:whitespace-nowrap"><PlateText pass={pass} /></Cell>
            <Cell className="text-fg-muted tabular-nums">{pass.plate && t('{{percent}} sure', { percent: percent(pass.confidence) })}</Cell>
            <Cell className="text-fg-muted">{vehicle(pass.label, pass.direction)}</Cell>
          </Row>
        ))}
        {found.kind === 'speeds' && found.page.items.map((passing) => (
          <Row key={passing.id} s={s} result={passing} from={passing.occurred_at}>
            <Cell><SpeedText passing={passing} /></Cell>
            <Cell className="text-fg-muted">{vehicle(passing.label, passing.direction)}</Cell>
          </Row>
        ))}
        {found.kind === 'faces' && found.page.items.map((face) => (
          <Row key={face.id} s={s} result={face} from={face.first_seen_at} until={face.occurred_at}>
            <Cell className="font-medium text-fg"><bdi>{face.name}</bdi></Cell>
            <Cell className="text-fg-muted tabular-nums">{t('{{percent}} alike', { percent: percent(face.similarity) })}</Cell>
          </Row>
        ))}
        {found.kind === 'reviews' && found.page.items.map((review) => (
          <Row key={review.id} s={s} result={review} from={review.occurred_at}>
            <Cell className="whitespace-nowrap"><RatingBadge rating={review.rating} /></Cell>
            <Cell className="basis-full sm:w-3/5"><ReviewText review={review} /></Cell>
          </Row>
        ))}
      </tbody>
    </table>
  );
}

function Cell({ className, children }: { className?: string; children: ReactNode }) {
  return <td role="cell" className={clsx('empty:hidden sm:empty:table-cell sm:px-3 sm:py-1.5 align-top', className)}>{children}</td>;
}

/** Time and monitor, which every kind has, and the way into the event. */
function Row({ s, result, from, until, children }: {
  s: ResultsPageState;
  result: { event_id?: number | null; monitor_id: number };
  /** The moment to play from: when it came into view, where that is known. */
  from: string;
  until?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { formatDateTime, formatTime } = useDateTimeFormat();
  const time = formatDateTime(from);
  const eventId = result.event_id;
  const play = eventId == null ? null : {
    to: '/events/$eventId', params: { eventId: String(eventId) }, search: { at: Math.floor(Date.parse(from) / 1000) },
  } as const;
  const open = () => {
    // Marking a plate to copy it is not a click on the row.
    if (play && !window.getSelection()?.toString()) void navigate(play);
  };
  return (
    <tr
      role="row"
      {...(play && rowClickHandlers(open))}
      className={clsx(
        'flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 border-b border-border-subtle hover:bg-surface-2 transition-colors sm:table-row',
        play && 'cursor-pointer',
      )}
    >
      <Cell className="sm:whitespace-nowrap">
        {play
          ? <Link {...play} aria-label={t('Play event {{id}} from {{time}}', { id: eventId, time })} className={`${link} font-medium`}>{time}</Link>
          : <span className="text-fg">{time}</span>}
        {until && until !== from && <span className="text-fg-dim"> {t('until {{time}}', { time: formatTime(until) })}</span>}
        {!play && <span className="block text-label text-fg-dim">{t('Nothing was recorded')}</span>}
      </Cell>
      <Cell className="text-fg-muted">{s.monitorName(result.monitor_id) ?? t('Monitor {{id}}', { id: result.monitor_id })}</Cell>
      {children}
    </tr>
  );
}
