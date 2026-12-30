import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ApiClientError } from '@/api/client';
import {
  getVisionSettings, removeVisionSettings, saveVisionSettings, testVisionSettings,
  type VisionSettings, type VisionUpdate,
} from '@/api/vision';
import { useToast } from '@/components/common/toastStore';
import { usePerms } from '@/features/auth/usePerms';
import { useAuthStore } from '@/stores/auth';
import { errorsFromDetails, type SettingErrors } from '../schema/pluginSchema';
import { useVisionProvider, VISION_KEY } from './useVisionProvider';

interface Draft {
  provider: string;
  model: string;
  address: string;
  allowDataCollection: boolean;
  /** Undefined: untouched. Null: remove the stored key. */
  key: string | null | undefined;
}

/** A change to confirm: cameras that are on already would follow it at once. */
interface Asking {
  update: VisionUpdate;
  cameras: number;
  /** How many of them this user may not see. */
  hidden: number;
}

/** The server in an address, without the rest of it. */
function hostOf(address: string): string {
  try {
    return new URL(address).host || address;
  } catch {
    return address;
  }
}

const NO_ERRORS: SettingErrors = {};

const draftOf = (s: VisionSettings | undefined): Draft => ({
  provider: s?.provider ?? '',
  model: s?.model ?? '',
  address: s?.server_url ?? '',
  allowDataCollection: s?.allow_data_collection ?? false,
  key: undefined,
});

/** The server's vision model provider with a draft of the changes, for both skins. */
export function useVisionSettingsPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const { can } = usePerms();
  const q = useVisionProvider();
  const saved = q.data;

  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<SettingErrors>(NO_ERRORS);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const original = draftOf(saved);
  const value = draft ?? original;
  const address = value.address.trim();
  const provider = saved?.providers.find((p) => p.name === value.provider);

  /** zm-api keeps a key, and has judged an address, only for these two together. */
  const sameTarget = saved?.configured === true && value.provider === saved.provider && address === original.address;
  const keyState: 'kept' | 'removed' | 'enter' = !saved?.has_key || !sameTarget || typeof value.key === 'string'
    ? 'enter'
    : value.key === null ? 'removed' : 'kept';
  const leave = (sameTarget ? saved.pictures_leave_network : provider?.pictures_leave_network) ?? null;
  const changed = draft != null && (
    (['provider', 'model', 'address', 'allowDataCollection'] as const).some((k) => value[k] !== original[k])
    || value.key === null || Boolean(value.key)
  );

  const settled = (now: VisionSettings) => {
    qc.setQueryData(VISION_KEY, now);
    // Each monitor's answer names the provider, and its problems follow from it.
    void qc.invalidateQueries({ queryKey: ['zmnext-monitor-vision'] });
    void qc.invalidateQueries({ queryKey: ['zmnext'] });
    setDraft(null);
    setErrors(NO_ERRORS);
  };
  const refused = (e: unknown) => {
    if (e instanceof ApiClientError) setErrors(errorsFromDetails(e.details));
  };
  const save = useMutation({
    mutationFn: saveVisionSettings,
    onSuccess: (now) => { settled(now); toast.success(t('Settings saved.')); },
    onError: (e) => { refused(e); toast.apiError(e); },
    onSettled: () => setAsking(null),
  });
  // Counted again at that moment: somebody may have switched one on since this page was opened.
  const count = useMutation({
    mutationFn: async (update: VisionUpdate) => {
      const now = await qc.fetchQuery({ queryKey: VISION_KEY, queryFn: getVisionSettings });
      return { update, cameras: now.cameras_on + now.cameras_on_hidden, hidden: now.cameras_on_hidden };
    },
    onSuccess: (found) => { if (found.cameras > 0) setAsking(found); else save.mutate(found.update); },
    onError: toast.apiError,
  });
  const remove = useMutation({
    mutationFn: removeVisionSettings,
    onSuccess: (now) => { settled(now); test.reset(); setConfirmRemove(false); },
    onError: (e) => { setConfirmRemove(false); toast.apiError(e); },
  });
  const test = useMutation({
    mutationFn: testVisionSettings,
    onError: refused,
  });

  useBlocker({
    shouldBlockFn: () => changed && useAuthStore.getState().isAuthenticated && !confirm(t('Leave without saving the changes?')),
    enableBeforeUnload: changed,
  });

  /** What to send, or null with the fields marked. */
  const checked = (): VisionUpdate | null => {
    const key = (value.key ?? '').trim();
    const wrong: SettingErrors = {};
    if (!provider) wrong.provider = t('Choose a provider.');
    if (!value.model.trim()) wrong.model = t('Enter a model.');
    if (provider?.needs_address && !address) wrong.server_url = t('Enter an address.');
    // Replace, with nothing entered, must not remove the key; nor can a company do without one.
    if (keyState === 'enter' && !key && ((saved?.has_key && sameTarget) || (provider?.needs_key && !address))) {
      wrong.api_key = t('Enter a key.');
    }
    if (Object.keys(wrong).length > 0) {
      setErrors(wrong);
      return null;
    }
    setErrors(NO_ERRORS);
    const update: VisionUpdate = {
      provider: value.provider,
      model: value.model.trim(),
      server_url: address || null,
      allow_data_collection: value.allowDataCollection,
    };
    if (keyState === 'removed') update.api_key = null;
    if (keyState === 'enter') {
      if (key) update.api_key = key;
      else if (saved?.has_key) update.api_key = null;
    }
    return update;
  };

  return {
    /** A zm-api without these routes. */
    missing: q.error instanceof ApiClientError && q.error.status === 404,
    loading: q.isLoading,
    error: q.error,
    refresh: () => { void q.refetch(); },
    canEdit: can('system', 'Edit'),
    saved,
    value,
    provider,
    errors,
    keyState,
    /** The stored key was for another provider or address. */
    keyLost: saved?.has_key === true && !sameTarget,
    /** Null when the address decides, and zm-api hasn't judged this one. */
    leave,
    changed,
    change: (fields: Partial<Draft>) => {
      const next = { ...value, ...fields };
      if (fields.provider !== undefined && fields.provider !== value.provider) {
        // A model, an address and a key belong to one provider.
        Object.assign(next, fields.provider === saved?.provider ? original : { model: '', address: '', key: undefined });
      }
      setDraft(next);
      setErrors(NO_ERRORS);
      // Its answer was about what was entered before.
      if (!test.isPending) test.reset();
    },
    reset: () => { setDraft(null); setErrors(NO_ERRORS); test.reset(); },
    save: () => {
      const update = checked();
      if (!update) return;
      // Another model at the same place gets the same pictures.
      if (sameTarget) save.mutate(update);
      else count.mutate(update);
    },
    asking,
    /** Who gets the pictures: the provider by name, or the server an address points at. */
    place: address || leave === null ? hostOf(address || provider?.default_address || '') : provider?.label ?? '',
    confirm: () => { if (asking) save.mutate(asking.update); },
    cancel: () => setAsking(null),
    saving: save.isPending,
    test: () => { const update = checked(); if (update) test.mutate(update); },
    testing: test.isPending,
    result: test.data,
    testError: test.error,
    confirmRemove,
    setConfirmRemove,
    remove: () => remove.mutate(),
    removing: remove.isPending,
    busy: count.isPending || save.isPending || remove.isPending || test.isPending,
  };
}

export type VisionSettingsPageState = ReturnType<typeof useVisionSettingsPage>;
