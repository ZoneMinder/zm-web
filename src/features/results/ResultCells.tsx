import { useTranslation } from 'react-i18next';
import { AlertOctagon, AlertTriangle, Bookmark } from 'lucide-react';
import type { EventReview, PlatePass, VehicleSpeed } from '@/api/results';
import { Badge } from '@/components/common/Badge';
import { useSpeedFormat } from './speed';

/** What one result says, for the results page and the event page alike. */

export function PlateText({ pass }: { pass: PlatePass }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {pass.plate
        ? <span dir="ltr" className="font-mono font-medium text-fg">{pass.plate}</span>
        : <span className="text-fg-dim">{t('Could not be read')}</span>}
      {pass.result === 'doubtful' && <Badge>{t('May be wrong')}</Badge>}
      {pass.watchlisted && <Badge tone="info"><Bookmark size={12} aria-hidden />{t('Watchlist')}</Badge>}
    </span>
  );
}

export function SpeedText({ passing }: { passing: VehicleSpeed }) {
  const { t } = useTranslation();
  const { speed, withMargin } = useSpeedFormat();
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <bdi className="font-mono tabular-nums text-fg whitespace-nowrap">{withMargin(passing.kmh, passing.margin_kmh)}</bdi>
      {passing.over_limit && (
        <Badge tone="warn"><AlertTriangle size={12} aria-hidden />{t('Over the limit')}</Badge>
      )}
      {passing.limit_kmh != null && (
        <span className="text-label text-fg-dim whitespace-nowrap">{t('limit {{speed}}', { speed: speed(passing.limit_kmh) })}</span>
      )}
    </span>
  );
}

/** Word and shape carry the rating; the colour only repeats it. */
export function RatingBadge({ rating }: { rating: EventReview['rating'] }) {
  const { t } = useTranslation();
  if (rating === 'urgent') return <Badge tone="danger"><AlertOctagon size={12} aria-hidden />{t('Urgent')}</Badge>;
  if (rating === 'unusual') return <Badge tone="warn"><AlertTriangle size={12} aria-hidden />{t('Unusual')}</Badge>;
  if (rating === 'normal') return <span className="text-label text-fg-dim">{t('Normal')}</span>;
  return null;
}

/** Text a model wrote, as plain text, in whatever direction it is written. */
export function ReviewText({ review }: { review: EventReview }) {
  return <span dir="auto" className="block text-fg whitespace-pre-wrap break-words">{review.summary}</span>;
}
