import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ScanSearch } from 'lucide-react';

import { getEventResults } from '@/api/results';
import { Panel } from '@/components/common/Panel';
import { QueryState } from '@/components/common/QueryState';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import { PlateText, RatingBadge, ReviewText, SpeedText } from '@/features/results/ResultCells';
import { useDirectionText, useLabelText } from '@/features/results/resultText';
import { useResultsStatus } from '@/features/results/useResultsStatus';
import { useAuthStore } from '@/stores/auth';

/**
 * The plates, speeds, faces and reviews of one event, each with a button that
 * plays from its moment. An event without any has no panel at all.
 */
export function EventFindings({ eventId, startTime, onSeek }: {
  eventId: number;
  startTime: Date | null;
  onSeek: (seconds: number) => void;
}) {
  const { t } = useTranslation();
  const labelText = useLabelText();
  const directionText = useDirectionText();
  const user = useAuthStore((s) => s.user?.user);
  const kept = useResultsStatus().data === true;
  const { data, isError, error, refetch } = useQuery({
    // By account: these are personal data (see useResultsPage).
    queryKey: ['results', user, 'event', eventId],
    queryFn: () => getEventResults(eventId),
    enabled: kept,
  });

  if (isError) {
    return (
      <Panel title={t('Found in this event')} icon={<ScanSearch size={16} />}>
        <QueryState isLoading={false} isError error={error} onRetry={() => void refetch()} className="!py-2" />
      </Panel>
    );
  }
  if (!data || [data.plates, data.speeds, data.faces, data.reviews].every((list) => list.length === 0)) return null;

  const row = (id: number, moment: string, what: ReactNode) => (
    <Moment key={id} moment={moment} startTime={startTime} onSeek={onSeek}>{what}</Moment>
  );
  const vehicle = (label: string, direction: string) => (
    <span className="text-fg-dim">{[label && labelText(label), directionText(direction)].filter(Boolean).join(', ')}</span>
  );

  return (
    <Panel title={t('Found in this event')} icon={<ScanSearch size={16} />} noPadding>
      <div className="max-h-96 overflow-auto text-sm" data-testid="event-findings">
        <Group title={t('Plates')}>
          {data.plates.map((pass) => row(pass.id, pass.first_seen_at, <><PlateText pass={pass} />{vehicle(pass.label, pass.direction)}</>))}
        </Group>
        <Group title={t('Speeds')}>
          {data.speeds.map((passing) => row(passing.id, passing.occurred_at, <><SpeedText passing={passing} />{vehicle(passing.label, passing.direction)}</>))}
        </Group>
        <Group title={t('Faces')}>
          {data.faces.map((face) => row(face.id, face.first_seen_at, <bdi className="text-fg">{face.name}</bdi>))}
        </Group>
        <Group title={t('Reviews')} note={t('A vision model wrote these texts and they can be wrong.')}>
          {data.reviews.map((review) => row(review.id, review.occurred_at, (
            <><RatingBadge rating={review.rating} /><span className="basis-64 grow"><ReviewText review={review} /></span></>
          )))}
        </Group>
      </div>
    </Panel>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <section className="px-3 py-2 border-b border-border-subtle last:border-0">
      <h4 className="text-xs font-medium text-fg-dim">{title}</h4>
      <ul aria-label={title}>{children}</ul>
      {note && <p className="pt-1 text-label text-fg-dim">{note}</p>}
    </section>
  );
}

function Moment({ moment, startTime, onSeek, children }: {
  moment: string;
  startTime: Date | null;
  onSeek: (seconds: number) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { formatTime } = useDateTimeFormat();
  const time = formatTime(moment);
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1">
      <button
        type="button"
        disabled={!startTime}
        // A vehicle can come into view just before the recording starts.
        onClick={() => startTime && onSeek(Math.max(0, (Date.parse(moment) - startTime.getTime()) / 1000))}
        aria-label={t('Play from {{time}}', { time })}
        className="font-mono tabular-nums text-accent hover:underline whitespace-nowrap"
      >
        {time}
      </button>
      {children}
    </li>
  );
}
