import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { AlertTriangle, ArrowLeft, Download, Play, RefreshCw, Trash2, X, ZoomIn } from 'lucide-react';

import {
  createMediaToken, redactionFrameUrl, redactionVideoUrl,
  type Cover, type CoverStyle, type RedactionFrame, type RedactionJob, type RedactionPreview, type RedactionTrack,
} from '@/api/redactions';
import { AppShell } from '@/skins/AppShell';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Checkbox } from '@/components/common/Checkbox';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Modal } from '@/components/common/Modal';
import { Panel } from '@/components/common/Panel';
import { QueryState } from '@/components/common/QueryState';
import { Select } from '@/components/common/Select';
import { iconButtonClasses } from '@/components/common/styles';
import { NoPermission } from '@/features/auth/RequirePerm';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import { isJobFinished } from '@/features/events/eventMedia';
import {
  clock, COVERS, coverLabel, jobFailure, kindLabel, requestError, stageLabel, stillRecording, styleLabel,
} from '@/features/redact/redactText';
import { useMediaToken } from '@/features/redact/useMediaToken';
import { isExpired, useRedactPage, type RedactPageState } from '@/features/redact/useRedactPage';
import { formatBytes } from '@/lib/format';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

const hint = 'text-label text-fg-dim';
const legend = 'text-sm font-medium text-fg';
/** Below this share, whoever asked to be visible may not be satisfied with the copy. */
const SHOWS_WELL = 0.8;

/**
 * Copies of an event for somebody who is in it, with everybody else covered.
 * The copies come first: whoever returns to the page returns for those.
 */
export default function EventRedactPage({ eventId }: { eventId: number }) {
  const { t } = useTranslation();
  const title = t('Redacted copy of event {{id}}', { id: eventId });
  useDocumentTitle(title);
  const s = useRedactPage(eventId);
  const copiesRef = useRef<HTMLDivElement>(null);

  if (!s.isAuthenticated) return null;

  const state = !s.allowed ? <Notice title={t('No access')}><NoPermission /></Notice>
    : s.status.isPending ? <QueryState isLoading />
      : s.status.isError ? <QueryState isLoading={false} isError error={s.status.error} onRetry={() => void s.status.refetch()} />
        : !s.status.data ? (
          <Notice title={t('This server can\'t make redacted copies')}>
            <p>{t('Redacted copies need a newer zm-api.')}</p>
          </Notice>
        ) : s.eventMissing ? (
          <Notice title={t('Event was not found.')}>
            <p>{t('It may have been deleted. Its redacted copies are deleted with it.')}</p>
          </Notice>
        ) : null;

  return (
    <AppShell title={title}>
      <main className="flex-1 min-h-0 flex flex-col">
        <div className="flex items-center gap-3 px-3 h-11 shrink-0 border-b border-border-subtle bg-surface">
          <Link
            to="/events/$eventId"
            params={{ eventId: String(eventId) }}
            className="inline-flex items-center gap-1.5 text-xs text-fg-dim hover:text-fg transition-colors"
          >
            <ArrowLeft size={14} className="rtl:-scale-x-100" aria-hidden />
            {t('Event {{id}}', { id: eventId })}
          </Link>
          <h1 className="text-sm font-medium text-fg truncate">{t('Redacted copy')}</h1>
          <button type="button" onClick={s.refresh} aria-label={t('Refresh')} title={t('Refresh')} className={clsx(iconButtonClasses('ghost', 'sm'), 'ms-auto')}>
            <RefreshCw size={14} aria-hidden />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-3">
          {state ?? (
            <QueryState
              isLoading={s.event.isLoading || s.list.isLoading}
              isError={s.event.isError || s.list.isError}
              error={s.event.error ?? s.list.error}
              onRetry={s.refresh}
            >
              <div className="max-w-4xl mx-auto space-y-3">
                <div ref={copiesRef} tabIndex={-1} className="focus:outline-none">
                  {s.copies.length > 0 && <Copies s={s} eventId={eventId} />}
                </div>
                {s.event.data?.end_date_time
                  ? <NewCopy s={s} eventId={eventId} onQueued={() => copiesRef.current?.focus()} />
                  : <Panel><p className="text-sm text-fg">{stillRecording(t)}</p></Panel>}
              </div>
            </QueryState>
          )}
        </div>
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

function Problem({ children }: { children: ReactNode }) {
  return <p role="alert" className="text-sm text-danger">{children}</p>;
}

/* ------------------------------------------------------------------------ */
/*  The form                                                                */
/* ------------------------------------------------------------------------ */

function NewCopy({ s, eventId, onQueued }: { s: RedactPageState; eventId: number; onQueued: () => void }) {
  const { t } = useTranslation();
  const [cover, setCover] = useState<Cover[]>(['people', 'plates']);
  const [style, setStyle] = useState<CoverStyle>('solid');
  const [sound, setSound] = useState(false);
  const [nothing, setNothing] = useState(false);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setNothing(cover.length === 0);
    if (cover.length > 0) s.make.mutate({ cover, style, sound }, { onSuccess: onQueued });
  };

  return (
    <Panel title={t('New copy')}>
      <form onSubmit={onSubmit} className="space-y-4">
        <p className="text-sm text-fg-muted">
          {t('Makes a new video of this event with the things you choose covered. The recording itself does not change.')}
        </p>
        <fieldset className="space-y-2">
          <legend className={legend}>{t('What to cover')}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {COVERS.map((what) => (
              <Checkbox
                key={what}
                label={coverLabel(t, what)}
                checked={cover.includes(what)}
                onChange={(e) => setCover(COVERS.filter((c) => (c === what ? e.target.checked : cover.includes(c))))}
              />
            ))}
          </div>
          <p className={hint}>
            {t('Clothes and a walk can give somebody away when only the face is covered. If the server can\'t find plates, it covers the whole vehicle.')}
          </p>
        </fieldset>
        <Select label={t('How to cover it')} size="sm" className="max-w-xs" value={style} onChange={(e) => setStyle(e.target.value as CoverStyle)}>
          <option value="solid">{styleLabel(t, 'solid')}</option>
          <option value="pixelate">{styleLabel(t, 'pixelate')}</option>
        </Select>
        <div>
          <Checkbox label={t('Keep the sound')} checked={sound} onChange={(e) => setSound(e.target.checked)} />
          <p className={hint}>{t('A voice can give somebody away too.')}</p>
        </div>
        <WhoStays s={s} eventId={eventId} />
        <div className="space-y-2">
          {nothing && <Problem>{t('Choose at least one thing to cover.')}</Problem>}
          {s.make.isError && <Problem>{requestError(t, s.make.error)}</Problem>}
          <Button type="submit" variant="primary" disabled={s.make.isPending}>{t('Make the copy')}</Button>
        </div>
      </form>
    </Panel>
  );
}

function WhoStays({ s, eventId }: { s: RedactPageState; eventId: number }) {
  const { t } = useTranslation();
  const { previewJob: job, preview } = s;
  const going = job !== undefined && !isJobFinished(job.status);

  return (
    <section aria-label={t('Who stays visible')} className="space-y-3 border-t border-border-subtle py-3">
      <h4 className={legend}>{t('Who stays visible (optional)')}</h4>
      <p className="text-sm text-fg-muted">
        {t('The server can look for everybody in the recording and number them. Then you choose who stays visible, such as the person who asked.')}
      </p>
      {/* Stays mounted, so a screen reader hears each change. */}
      <p role="status" className="text-sm text-fg">
        {going ? jobStatus(t, job) : preview.data && (preview.data.tracks.length > 0
          ? t('Choose the numbers that stay visible.')
          : t('The software found no people or vehicles. It can miss some, so look for yourself.'))}
      </p>
      {going && <Progress job={job} label={t('Progress of the search')} />}
      {job?.status === 'failed' && <Failure job={job} />}
      {s.find.isError && <Problem>{requestError(t, s.find.error)}</Problem>}
      {going ? s.canRemove(job) && <RemoveButton s={s} job={job} /> : (
        <Button size="sm" onClick={() => s.find.mutate()} disabled={s.find.isPending}>
          {preview.data ? t('Look again') : t('Find who is in it')}
        </Button>
      )}
      {preview.isError && <Problem>{requestError(t, preview.error)}</Problem>}
      {preview.data && job && <Found key={job.id} s={s} eventId={eventId} jobId={job.id} found={preview.data} />}
    </section>
  );
}

function Found({ s, eventId, jobId, found }: { s: RedactPageState; eventId: number; jobId: number; found: RedactionPreview }) {
  const { t } = useTranslation();
  const [larger, setLarger] = useState<RedactionFrame | null>(null);
  const token = useMediaToken('stills', { renew: true });
  const inNoPicture = found.tracks.filter((track) => track.frames.length === 0);
  const still = (frame: RedactionFrame, large?: boolean) => (
    <Still s={s} frame={frame} tracks={found.tracks} src={token.data && redactionFrameUrl(eventId, jobId, frame.name, token.data)} onLarger={large ? undefined : () => setLarger(frame)} />
  );

  return (
    <>
      {found.tracks.length > 0 && (
        <p className={hint}>
          {t('Somebody who goes out of sight and comes back has more than one number. Choose all of them. The server deletes these pictures after a day.')}
        </p>
      )}
      {token.isError && <Problem>{requestError(t, token.error)}</Problem>}
      <ul className="grid gap-4 sm:grid-cols-2">
        {found.frames.map((frame) => <li key={frame.name}>{still(frame)}</li>)}
      </ul>
      {inNoPicture.length > 0 && (
        <fieldset>
          <legend className={legend}>{t('In no picture')}</legend>
          <Numbers s={s} tracks={inNoPicture} />
        </fieldset>
      )}
      {found.tracks.length > 0 && (
        <p className="text-sm font-medium text-fg">
          {s.keep.length > 0 ? t('Stays visible: {{numbers}}', { numbers: s.keep.join(', ') }) : t('Nobody stays visible.')}
        </p>
      )}
      {s.keep.length > 0 && (
        <p className={hint}>
          {t('Somebody who walks right beside somebody you keep can stay visible too. Look for that when you check the copy.')}
        </p>
      )}
      {larger && (
        <Modal isOpen onClose={() => setLarger(null)} title={t('At {{time}}', { time: clock(larger.seconds) })} size="full">
          {still(larger, true)}
        </Modal>
      )}
    </>
  );
}

/** A picture with its people and vehicles: a click on one, or its checkbox below, chooses it. */
function Still({ s, frame, tracks, src, onLarger }: {
  s: RedactPageState;
  frame: RedactionFrame;
  tracks: RedactionTrack[];
  /** Not there until there is a token for it. */
  src: string | undefined;
  onLarger?: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const time = clock(frame.seconds);
  const here = tracks.filter((track) => frame.tracks.some((box) => box.number === track.number));
  return (
    <fieldset className="min-w-0">
      <legend className={clsx(legend, !onLarger && 'sr-only')}>{t('At {{time}}', { time })}</legend>
      <div className="flex justify-center">
        <div dir="ltr" className="relative">
          <img
            src={src}
            width={frame.width}
            height={frame.height}
            alt={here.length > 0
              ? t('The recording at {{time}}, with numbers {{numbers}}', { time, numbers: here.map((track) => track.number).join(', ') })
              : t('The recording at {{time}}', { time })}
            className={onLarger ? 'w-full h-auto' : 'max-w-full w-auto h-auto max-h-[60vh]'}
          />
          {frame.tracks.map(({ number, box: [left, top, width, height] }) => (
            <label
              key={number}
              htmlFor={`${id}-${number}`}
              data-testid={`box-${number}`}
              style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
              className={clsx('absolute cursor-pointer border-2', s.keep.includes(number) ? 'border-accent bg-accent/20' : 'border-transparent')}
            >
              {/* Drawn again over the server's, which is too small to read on a phone. */}
              <span className={clsx(
                'absolute top-0 start-0 px-1 text-xs font-mono',
                s.keep.includes(number) ? 'bg-accent text-accent-fg' : 'bg-black/70 text-white',
              )}
              >
                {number}
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="flex items-start gap-2 pt-1">
        <Numbers s={s} tracks={here} id={id} />
        {onLarger && (
          <Button size="sm" variant="ghost" onClick={onLarger} className="ms-auto shrink-0">
            <ZoomIn size={14} aria-hidden />
            {t('Larger')}
          </Button>
        )}
      </div>
    </fieldset>
  );
}

function Numbers({ s, tracks, id }: { s: RedactPageState; tracks: RedactionTrack[]; id?: string }) {
  const { t } = useTranslation();
  const own = useId();
  const box = id ?? own;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 max-h-48 overflow-auto">
      {tracks.map(({ number, kind, from_seconds, to_seconds }) => (
        <div key={number} className="flex items-center gap-2 text-sm text-fg-muted">
          <Checkbox
            id={`${box}-${number}`}
            // The label in the picture is one more, for the mouse. This one is the name.
            aria-labelledby={`${box}-${number}-name`}
            checked={s.keep.includes(number)}
            onChange={() => s.toggleKeep(number)}
          />
          <label id={`${box}-${number}-name`} htmlFor={`${box}-${number}`} className="cursor-pointer">
            {t('Number {{number}}, {{kind}}, {{from}} to {{to}}', {
              number, kind: kindLabel(t, kind), from: clock(from_seconds), to: clock(to_seconds),
            })}
          </label>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/*  The jobs                                                                */
/* ------------------------------------------------------------------------ */

type T = ReturnType<typeof useTranslation>['t'];

function jobStatus(t: T, job: RedactionJob): string {
  switch (job.status) {
    case 'queued': return t('Waiting for its turn. The server makes one video at a time.');
    case 'running': return stageLabel(t, job.progress?.stage);
    case 'done': return isExpired(job) ? t('Expired') : t('Ready to be checked');
    case 'cancelled': return t('Cancelled');
    default: return t('Failed');
  }
}

function Progress({ job, label }: { job: RedactionJob; label: string }) {
  if (job.status !== 'running') return null;
  const done = job.progress?.done;
  return (
    <div className="flex items-center gap-2 text-xs text-fg-dim">
      {/* Without a value it says that it is busy. */}
      <progress
        aria-label={label}
        value={done}
        max={1}
        className="h-1 w-32 [&::-webkit-progress-bar]:bg-surface-2 [&::-webkit-progress-value]:bg-accent"
      />
      {done != null && <span className="font-mono tabular-nums">{Math.floor(done * 100)}%</span>}
    </div>
  );
}

function Failure({ job }: { job: RedactionJob }) {
  const { t } = useTranslation();
  const { text, raw } = jobFailure(t, job.error);
  return (
    <div role="alert" className="text-sm text-danger">
      <p>{text}</p>
      {raw && <p dir="ltr" className="text-label text-fg-dim font-mono break-words">{raw}</p>}
    </div>
  );
}

function RemoveButton({ s, job }: { s: RedactPageState; job: RedactionJob }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const finished = isJobFinished(job.status);
  const remove = () => s.remove.mutate(job, { onSettled: () => setAsking(false) });
  const failed = s.remove.isError && s.remove.variables.id === job.id;
  return (
    <>
      <Button size="sm" onClick={finished ? () => setAsking(true) : remove} disabled={s.remove.isPending}>
        {finished ? <Trash2 size={14} aria-hidden /> : <X size={14} aria-hidden />}
        {finished ? t('Delete') : t('Cancel')}
      </Button>
      {failed && <Problem>{requestError(t, s.remove.error)}</Problem>}
      <ConfirmDialog
        isOpen={asking}
        onClose={() => setAsking(false)}
        onConfirm={remove}
        title={t('Delete copy {{id}}', { id: job.id })}
        message={t('This deletes the copy. The recording stays.')}
        confirmText={t('Delete')}
        isLoading={s.remove.isPending}
      />
    </>
  );
}

function Copies({ s, eventId }: { s: RedactPageState; eventId: number }) {
  const { t } = useTranslation();
  return (
    <Panel title={t('Copies')} noPadding>
      <ul aria-label={t('Copies')} className="divide-y divide-border-subtle">
        {s.copies.map((job) => (
          <li key={job.id} aria-label={t('Copy {{id}}', { id: job.id })} className="p-4 space-y-2">
            <Copy s={s} job={job} eventId={eventId} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Copy({ s, job, eventId }: { s: RedactPageState; job: RedactionJob; eventId: number }) {
  const { t } = useTranslation();
  const { formatDateTime } = useDateTimeFormat();
  const [watching, setWatching] = useState(false);
  const [saving, setSaving] = useState(false);
  const { params, result } = job;
  const there = job.status === 'done' && !isExpired(job);
  const checkIt = t('Software misses people. Someone must watch this whole copy, from start to end, before you hand it over.');

  const save = useMutation({
    mutationFn: createMediaToken,
    onSuccess: ({ token }) => {
      const a = document.createElement('a');
      a.href = redactionVideoUrl(eventId, job.id, token);
      // The server names the file. An empty `download` keeps the page where it is.
      a.download = '';
      document.body.appendChild(a);
      a.click();
      a.remove();
    },
    onSettled: () => setSaving(false),
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p role="status" className="text-sm font-medium text-fg">{jobStatus(t, job)}</p>
        <Progress job={job} label={t('Progress of copy {{id}}', { id: job.id })} />
      </div>
      <p className="text-xs text-fg-dim">
        {t('Asked for by {{name}} on {{date}}', { name: params.requested_by ?? '?', date: formatDateTime(job.created_at) })}
      </p>
      <p className="text-xs text-fg-dim">
        {[
          t('Covered: {{things}}', { things: (params.cover ?? []).map((what) => coverLabel(t, what)).join(', ') }),
          styleLabel(t, params.style ?? 'solid'),
          (result?.sound ?? params.sound) ? t('With sound') : t('No sound'),
          result && formatBytes(result.bytes),
        ].filter(Boolean).join(' · ')}
      </p>
      {job.status === 'failed' && <Failure job={job} />}
      {there && result?.kept?.map(({ number, shown }) => (shown >= SHOWS_WELL ? (
        <p key={number} className="text-sm text-fg-muted">{t('Number {{number}} stays visible.', { number })}</p>
      ) : (
        <Warning key={number}>
          {t('Only {{percent}}% of number {{number}} shows, because others who must be hidden are in the way. Check that this is enough.', {
            percent: Math.floor(shown * 100), number,
          })}
        </Warning>
      )))}
      {there && <Warning>{checkIt}</Warning>}
      {save.isError && <Problem>{requestError(t, save.error)}</Problem>}
      {watching && there && <Player eventId={eventId} jobId={job.id} />}
      <div className="flex flex-wrap items-center gap-2">
        {there && (
          <>
            <Button size="sm" variant="primary" aria-expanded={watching} onClick={() => setWatching(!watching)}>
              {watching ? <X size={14} aria-hidden /> : <Play size={14} aria-hidden />}
              {watching ? t('Close the player') : t('Watch')}
            </Button>
            <Button size="sm" onClick={() => setSaving(true)}>
              <Download size={14} aria-hidden />
              {t('Download')}
            </Button>
          </>
        )}
        {s.canRemove(job) && <RemoveButton s={s} job={job} />}
        {job.status === 'done' && job.expires_at && (
          <span className="text-xs text-fg-dim">
            {there
              ? t('Deleted automatically on {{date}}', { date: formatDateTime(job.expires_at) })
              : t('The video was deleted on {{date}}', { date: formatDateTime(job.expires_at) })}
          </span>
        )}
      </div>
      <ConfirmDialog
        isOpen={saving}
        onClose={() => setSaving(false)}
        onConfirm={() => save.mutate()}
        title={t('Before you hand it over')}
        message={checkIt}
        confirmText={t('Download')}
        variant="warning"
        isLoading={save.isPending}
      />
    </>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm text-fg">
      <Badge tone="warn"><AlertTriangle size={14} aria-hidden /></Badge>
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/**
 * The token in the address lasts an hour, and to watch a whole copy with care
 * can take longer. A new address starts the video over, so only an error
 * brings one, and the video goes on at the same place.
 */
function Player({ eventId, jobId }: { eventId: number; jobId: number }) {
  const { t } = useTranslation();
  const token = useMediaToken(`copy-${jobId}`);
  const [broken, setBroken] = useState(false);
  const works = useRef(false);
  const resumeAt = useRef(0);
  if (token.isError) return <Problem>{requestError(t, token.error)}</Problem>;
  if (broken) return <Problem>{t('This copy can\'t be played here. It may have been deleted. You can try to download it.')}</Problem>;
  if (!token.data) return null;
  return (
    <video
      dir="ltr"
      controls
      autoPlay
      src={redactionVideoUrl(eventId, jobId, token.data)}
      aria-label={t('Copy {{id}}', { id: jobId })}
      onLoadedMetadata={(e) => {
        works.current = true;
        if (resumeAt.current > 0) e.currentTarget.currentTime = resumeAt.current;
      }}
      onError={(e) => {
        // This address has never worked, so another one won't either.
        if (!works.current) return setBroken(true);
        works.current = false;
        resumeAt.current = e.currentTarget.currentTime;
        void token.refetch();
      }}
      className="w-full max-h-[70vh] bg-black"
    />
  );
}
