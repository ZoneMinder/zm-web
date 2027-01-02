import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiClientError } from '@/api/client';
import { clearMonitorDetection, getMonitorDetection, saveMonitorDetection, type DetectionModel } from '@/api/zmnext';
import {
  checkSettings, errorsFromDetails, isRecord, type SettingErrors, type SettingSchema, type Settings,
} from './schema/pluginSchema';
import { usePlugins } from './usePlugins';

/** The detector zm-api builds a pipeline around, and the settings of it a monitor may set for itself. */
const DETECTOR = 'decode_detect';
/** In the order to show them. */
const DETECTION_SETTINGS = [
  'class_filter', 'conf_threshold', 'still_after', 'roi_motion', 'motion_events', 'max_fps',
  'model_path', 'input_size', 'stream_filter', 'hw', 'motion',
];

/** The settings a model puts in place of the server's own. */
const broughtBy = (model: DetectionModel | undefined): Settings =>
  ({ ...model?.settings, ...(model?.input_size != null && { input_size: model.input_size }) });

/**
 * What `value` falls back on. zm-api worked `defaults` out for the `saved`
 * model, and a model brings settings of its own along.
 */
export function defaultsFor(value: Settings, saved: Settings, defaults: Settings, models: DetectionModel[]): Settings {
  const modelOf = (s: Settings) => s.model_path ?? defaults.model_path;
  const find = (name: unknown) => models.find((m) => m.name === name);
  if (modelOf(value) === modelOf(saved)) return defaults;
  const last = find(modelOf(saved));
  const out = { ...defaults };
  // Where the saved model's setting stands in place of the server's, that isn't known, so show none.
  if (last?.settings || modelOf(saved) !== defaults.model_path) {
    for (const [key, brought] of Object.entries(broughtBy(last))) if (out[key] === brought) out[key] = '';
  }
  return { ...out, ...broughtBy(find(modelOf(value))) };
}

const NOTHING: Settings = {};
const NO_ERRORS: SettingErrors = {};

/** A zm-next monitor's detection settings, with a draft of the changes. Null, for a monitor on zmc, asks nothing. */
export function useDetectionSettings(monitorId: number | null) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const enabled = monitorId != null;
  const { plugins, models, defaultModel, noModel, loading } = usePlugins(enabled);
  const schema = useMemo(() => {
    const s = plugins.find((p) => p.kind === DETECTOR)?.schema;
    return isRecord(s) && isRecord(s.properties) ? (s as SettingSchema) : null;
  }, [plugins]);
  const q = useQuery({
    queryKey: ['zmnext-detection', monitorId],
    queryFn: () => getMonitorDetection(monitorId!),
    enabled: enabled && schema != null,
    staleTime: 60_000,
  });

  // null = untouched, so a refetch shows through until something is changed.
  const [draft, setDraft] = useState<Settings | null>(null);
  const [errors, setErrors] = useState<SettingErrors>(NO_ERRORS);
  const saved = q.data?.settings ?? NOTHING;
  const value = draft ?? saved;
  const applies = q.data?.applies;
  const offered = useMemo(
    () => new Set(DETECTION_SETTINGS.filter((k) => applies?.includes(k) ?? true)),
    [applies],
  );
  const changeCount = draft == null ? 0
    : [...new Set([...Object.keys(draft), ...Object.keys(saved)])]
        .filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k])).length;

  return {
    /** Null while there is nothing to edit: still loading, an older zm-api, or a stored pipeline in charge. */
    form: schema && q.data?.in_use ? {
      schema,
      models,
      modelsKnown: defaultModel != null,
      value,
      only: offered,
      inherited: defaultsFor(value, saved, q.data.defaults ?? q.data.effective ?? NOTHING, models),
      errors,
    } : null,
    /** Set when these settings leave the model to the server and it has none. */
    noModel: value.model_path == null ? noModel : null,
    loading: loading || (schema != null && q.isLoading),
    /** They exist, and could not be read. */
    failed: q.isError,
    refetch: () => { if (schema) void q.refetch(); },
    /** A pipeline stored for this monitor is in charge, so these settings do nothing. */
    stored: q.data?.in_use === false,
    changeCount,
    change: (edited: Settings) => {
      const next = { ...edited };
      if (edited.model_path !== value.model_path) {
        const model = models.find((m) => m.name === edited.model_path);
        // The size set for the last model would be refused with this one.
        if (model?.input_size != null) delete next.input_size;
        // Not offered here, and wrong for a model of another kind.
        if (model?.settings) delete next.model_format;
      }
      setDraft(next);
      // Once something has been refused, fixing it clears its message.
      if (errors !== NO_ERRORS && schema) {
        const now = checkSettings(schema, next, t);
        setErrors(Object.keys(now).length > 0 ? now : NO_ERRORS);
      }
    },
    /** False, with the settings marked, when something can't be saved as it is. */
    check: (): boolean => {
      if (changeCount === 0 || !schema) return true;
      const now = checkSettings(schema, value, t);
      setErrors(Object.keys(now).length > 0 ? now : NO_ERRORS);
      return Object.keys(now).length === 0;
    },
    save: async () => {
      if (monitorId == null) return;
      try {
        // The answer is what is set now: with it in place, nothing is left to re-read before the next save.
        const now = Object.keys(value).length === 0
          ? await clearMonitorDetection(monitorId)
          : await saveMonitorDetection(monitorId, value);
        qc.setQueryData(['zmnext-detection', monitorId], now);
      } catch (e) {
        if (e instanceof ApiClientError) setErrors(errorsFromDetails(e.details));
        throw e;
      }
      setDraft(null);
      setErrors(NO_ERRORS);
      void qc.invalidateQueries({ queryKey: ['zmnext-pipeline', monitorId] });
    },
    reset: () => {
      setDraft(null);
      setErrors(NO_ERRORS);
    },
  };
}

export type DetectionState = ReturnType<typeof useDetectionSettings>;
