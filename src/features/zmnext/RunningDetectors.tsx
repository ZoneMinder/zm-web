import { useTranslation } from 'react-i18next';
import type { Monitor } from '@/types';
import { detectorsOf } from './detectors';
import { ModelLicense } from './ModelLicense';
import { usePipeline } from './usePipeline';
import { usePlugins } from './usePlugins';

/**
 * What the monitor's pipeline runs, read only: it comes from a zm-api that
 * takes no settings per monitor, or from a pipeline stored for this one.
 */
export function RunningDetectors({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation();
  const { data, isError, isLoading } = usePipeline(monitor);
  const { models, defaultModel } = usePlugins(true);

  if (isLoading) return <p className="text-sm text-fg-dim">{t('Loading…')}</p>;
  if (isError || !data) return <p className="text-sm text-fg-muted">{t('Could not read the detection settings.')}</p>;
  const detectors = detectorsOf(data);
  if (detectors.length === 0) {
    return (
      <p className="text-sm text-fg-muted">
        {monitor.analysing === 'None' ? t('Nothing is detected while Analysing is None.') : t('This monitor runs no detector.')}
      </p>
    );
  }
  return (
    <>
      {detectors.map((d) => (
        <div key={d.id} className="mb-3">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
            {[
              [t('Model'), d.model ?? (defaultModel ? t('Default ({{value}})', { value: defaultModel }) : t('Default'))],
              [t('Minimum confidence'), d.confidence == null ? null : `${Math.round(d.confidence * 100)}%`],
              [t('Model input size'), d.inputSize == null ? null : `${d.inputSize} × ${d.inputSize}`],
              [t('Hardware'), d.hardware === 'auto' ? t('Auto') : d.hardware],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-label text-fg-dim">{label}</dt>
                <dd className="text-sm text-fg break-words">{value ?? '—'}</dd>
              </div>
            ))}
          </dl>
          <ModelLicense model={models.find((m) => m.name === (d.model ?? defaultModel))} className="mt-3" />
        </div>
      ))}
      <p className="text-xs text-fg-dim">
        {data.stored
          ? t("From the pipeline stored for this monitor. It can't be changed here.")
          : t("Set in zm-api's configuration for every zm-next monitor. It can't be changed here.")}
      </p>
    </>
  );
}
