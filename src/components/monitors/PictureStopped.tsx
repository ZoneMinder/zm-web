import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import type { StoppedPicture } from '@/features/monitors/usePictureStopped';
import { usesZmNext } from '@/features/zmnext/engine';
import { useWorkerHealth } from '@/features/zmnext/useZmNextStatus';
import { stoppedReason } from '@/features/zmnext/workerText';
import type { Monitor } from '@/types';

interface PictureStoppedProps {
  /** From `usePictureStopped`; null while pictures come. */
  stopped: StoppedPicture | null;
  monitor: Pick<Monitor, 'id' | 'capture_engine'>;
  /** For a wall, where a screen reader can't tell whose picture it is. */
  name?: string;
  /** For a thumbnail in a table row, which has room for two words. */
  small?: boolean;
}

/**
 * Says over a live picture that it stopped, since when and, on zm-next, why.
 * The status region is there before and holds only the first line, so a screen
 * reader says it once and not again as the reason changes.
 */
export function PictureStopped({ stopped, monitor, name, small = false }: PictureStoppedProps) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pointer-events-none text-center text-xs text-white">
      <div role="status" data-testid="picture-stopped" className="max-w-full">
        {stopped && <Words since={stopped.since} name={name} small={small} />}
      </div>
      {stopped && !small && usesZmNext(monitor) && <Reason monitor={monitor} />}
    </div>
  );
}

function Words({ since, name, small }: { since: number | null; name?: string; small: boolean }) {
  const { t } = useTranslation();
  const { formatTime } = useDateTimeFormat();
  const words = since === null ? t('No picture yet') : t('No picture since {{time}}', { time: formatTime(new Date(since)) });
  return (
    <p className={clsx('bg-black/70', small ? 'text-[10px] leading-tight' : 'px-2 py-1 font-medium')}>
      {name && <span className="sr-only">{name}: </span>}
      {small && <span aria-hidden>{t('No picture')}</span>}
      <span className={small ? 'sr-only' : undefined}>{words}</span>
    </p>
  );
}

/** Asks for the worker's status only once a picture has stopped. */
function Reason({ monitor }: Pick<PictureStoppedProps, 'monitor'>) {
  const { t } = useTranslation();
  const reason = stoppedReason(t, useWorkerHealth(monitor));
  if (!reason) return null;
  return (
    <p dir="auto" title={reason.original ?? undefined} className="max-w-full px-2 py-1 bg-black/70 break-words pointer-events-auto">
      {reason.text}
    </p>
  );
}
