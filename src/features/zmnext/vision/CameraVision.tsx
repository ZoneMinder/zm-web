import { useId } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/common/Checkbox';
import { usePerms } from '@/features/auth/usePerms';
import type { FormLook } from '../schema/formLook';
import type { DetectionPageState } from '../detection/useDetectionPage';
import { WorkerNotice } from '../WorkerNotice';
import { PicturesNote } from './PicturesNote';

/** Whether a vision model describes this camera's events, and where the pictures go for it. */
export function CameraVision({ page, look }: { page: DetectionPageState; look: FormLook }) {
  const { t } = useTranslation();
  const { can } = usePerms();
  const id = useId();
  const { saved, value, provider, address, change } = page.vision;
  if (!saved) return null;
  if (!saved.in_use) return <p className="text-sm text-fg-muted">{t('The pipeline stored for this monitor decides this.')}</p>;

  // The page shows what the worker reports at its top already.
  const problems = saved.problems.filter((text) => !page.problems.some((p) => p.text === text));
  const rows = [
    ['describe_events', t('Describe events'), t('Writes what an event shows, so you can read it and search for it.')],
    ['review_events', t('Second look at events'), t('Looks again at what was followed, rates it as normal, unusual or urgent, and says why. It never holds back an event or an alert.')],
  ] as const;
  return (
    <div className="space-y-3 text-sm">
      {saved.provider == null ? (
        <p id={`${id}-note`} className="text-sm text-fg">
          {t('No provider is set for this.')}{' '}
          {can('system', 'Edit')
            ? <Link to="/settings/vision" className="text-accent underline">{t('Set up event descriptions')}</Link>
            : t('Ask an administrator to set one.')}
        </p>
      ) : (
        <PicturesNote id={`${id}-note`} leave={saved.pictures_leave_network} provider={provider} name={saved.provider} address={address} />
      )}
      {rows.map(([key, label, hint]) => (
        <div key={key}>
          <Checkbox
            label={label}
            checked={value[key]}
            // Nobody can say yet where the pictures would go, so it can only be switched off.
            disabled={!page.canEdit || page.busy || (saved.provider == null && !value[key])}
            onChange={(e) => change({ [key]: e.target.checked })}
            aria-describedby={`${id}-note ${id}-${key}`}
          />
          <p id={`${id}-${key}`} className={look.hint}>{hint}</p>
        </div>
      ))}
      {saved.provider != null && <WorkerNotice problems={problems.map((text) => ({ text, stops_recording: false }))} className="rounded border" />}
    </div>
  );
}
