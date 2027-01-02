import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import type { DetectionModel } from '@/api/zmnext';

/** A model's license, and what to check before using one with conditions. Nothing on a zm-api that doesn't say. */
export function ModelLicense({ id, model, className }: { id?: string; model: DetectionModel | undefined; className?: string }) {
  const { t } = useTranslation();
  if (model?.license === undefined) return null;
  const { license } = model;
  return (
    <div id={id} role="status" className={clsx('text-xs text-fg-muted', className)}>
      <p>{license ? t('License: {{license}}', { license }) : t('License not known. Look it up before you use the model.')}</p>
      {license?.startsWith('AGPL') && (
        <p className="mt-1 text-sm text-warn">
          {t('{{license}} sets conditions on using and sharing this model. Check that you can meet them before you use it.', { license })}
        </p>
      )}
    </div>
  );
}
