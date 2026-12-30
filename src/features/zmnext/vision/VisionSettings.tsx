import { useId, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { ApiClientError, apiErrorMessage } from '@/api/client';
import type { VisionProvider, VisionTestResult } from '@/api/vision';
import { Button } from '@/components/common/Button';
import { Checkbox } from '@/components/common/Checkbox';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import type { FormLook } from '../schema/formLook';
import { WorkerNotice } from '../WorkerNotice';
import { PicturesNote } from './PicturesNote';
import type { VisionSettingsPageState } from './useVisionSettingsPage';

/** The companies go by their own names. */
function providerLabel(t: TFunction, p: VisionProvider): string {
  if (p.name === 'local') return t('Local server');
  if (p.name === 'custom') return t('Other server');
  return p.label;
}

function testErrorText(t: TFunction, error: NonNullable<VisionTestResult['error']>): string {
  switch (error.code) {
    case 'wrong_key': return t('The provider does not accept the key.');
    case 'unknown_model': return t('The provider does not know this model, or the path in the address is wrong.');
    case 'no_credit': return t('The account at the provider has no credit left.');
    case 'too_many_requests': return t('The provider is getting too many requests. Try again in a minute.');
    case 'no_answer': return t('Nothing answered at the address in time.');
    case 'address_refused': return t('zm-api does not send pictures to this address.');
    case 'refused': return t('The provider refused the request or the picture.');
    case 'server_error': return t('The provider has a fault of its own. Try again later.');
    case 'unreadable': return t('Something answered at the address, but not the way this provider does.');
    default: return error.message;
  }
}

/** What saving does to the cameras that are switched on already. */
function whatFollows(t: TFunction, { asking, place, leave }: VisionSettingsPageState): string {
  if (!asking) return '';
  return [
    t('{{count}} camera will start sending pictures to {{place}}.', { count: asking.cameras, place }),
    leave ? t('The pictures leave your network.') : t('If that is not on your network, the pictures leave it.'),
    asking.hidden > 0 && t('That includes {{count}} camera you cannot see.', { count: asking.hidden }),
  ].filter(Boolean).join(' ');
}

interface RowProps {
  look: FormLook;
  id: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
}

function Row({ look, id, label, error, hint, children }: RowProps) {
  return (
    <div className={look.wide}>
      <div className={look.label}><label htmlFor={id}>{label}</label></div>
      <div className="min-w-0 flex-1">
        {children}
        {error && <p role="alert" id={`${id}-hint`} className={look.error}>{error}</p>}
        {!error && hint && <p id={`${id}-hint`} className={`${look.hint} break-words`}>{hint}</p>}
      </div>
    </div>
  );
}

/** Who describes events for the whole server. Shared by both skins, which bring their own chrome and buttons. */
export function VisionSettings({ page, look }: { page: VisionSettingsPageState; look: FormLook }) {
  const { t } = useTranslation();
  const id = useId();
  const { value, provider, saved, errors, canEdit, change } = page;
  if (page.missing) return <p className="text-sm text-fg-muted">{t('This server cannot describe events. It needs a newer zm-api.')}</p>;
  if (!saved) return null;

  const disabled = !canEdit || page.busy;
  const control = (name: string, key: string, described = true) => ({
    id: `${id}-${name}`,
    disabled,
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] || described ? `${id}-${name}-hint` : undefined,
    className: `${look.control(Boolean(errors[key]))} w-full`,
  });

  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-sm text-fg-muted">
        {t('A vision model looks at pictures from your cameras and writes what it sees. Choose it here, then switch it on for each camera on its Detection page.')}
      </p>
      <WorkerNotice problems={saved.problems.map((text) => ({ text, stops_recording: false }))} className="rounded border" />
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => { e.preventDefault(); if (page.changed && !disabled) page.save(); }}
      >
        <div className={look.grid}>
          <Row look={look} id={`${id}-provider`} label={t('Provider')} error={errors.provider}>
            <select
              {...control('provider', 'provider', false)}
              aria-describedby={errors.provider ? `${id}-provider-hint` : value.provider ? `${id}-note` : undefined}
              value={value.provider}
              onChange={(e) => change({ provider: e.target.value })}
            >
              <option value="" disabled>{t('Choose a provider')}</option>
              {saved.providers.map((p) => <option key={p.name} value={p.name}>{providerLabel(t, p)}</option>)}
            </select>
            {value.provider && (
              <PicturesNote id={`${id}-note`} leave={page.leave} provider={provider} name={value.provider} address={value.address} className="mt-2" />
            )}
          </Row>
          {provider && (
            <>
              <Row look={look} id={`${id}-model`} label={t('Model')} error={errors.model} hint={t('The name the provider gives it. It must be able to read pictures.')}>
                <input {...control('model', 'model')} type="text" dir="ltr" autoComplete="off" spellCheck={false} value={value.model} onChange={(e) => change({ model: e.target.value })} />
              </Row>
              <Row
                look={look}
                id={`${id}-address`}
                label={t('Address')}
                error={errors.server_url}
                hint={provider.default_address && t('Leave this empty to use {{address}}', { address: provider.default_address })}
              >
                <input
                  {...control('address', 'server_url', Boolean(provider.default_address))}
                  type="url"
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={provider.default_address ?? 'http://'}
                  value={value.address}
                  onChange={(e) => change({ address: e.target.value })}
                />
              </Row>
              <KeyRow page={page} look={look} control={control('key', 'api_key', page.keyState !== 'enter' || page.keyLost || !provider.needs_key)} />
              {provider.name === 'openrouter' && (
                <Row look={look} id={`${id}-collect`} label={t('Data')} hint={t('OpenRouter passes pictures on to other companies. Leave this off to use only those that do not keep them.')}>
                  <Checkbox
                    id={`${id}-collect`}
                    aria-describedby={`${id}-collect-hint`}
                    disabled={disabled}
                    checked={value.allowDataCollection}
                    onChange={(e) => change({ allowDataCollection: e.target.checked })}
                    label={t('Also use companies that may keep the pictures')}
                  />
                </Row>
              )}
            </>
          )}
        </div>
        {provider && canEdit && <TestPart page={page} />}
        {/* Enter saves; the buttons for it are in the page's own bar. */}
        <button type="submit" hidden />
      </form>
      {saved.configured && canEdit && (
        <div className="border-t border-border-subtle pt-4">
          <Button size="sm" onClick={() => page.setConfirmRemove(true)} disabled={page.busy}>{t('Remove provider')}</Button>
        </div>
      )}
      <ConfirmDialog
        isOpen={page.asking != null}
        onClose={page.cancel}
        onConfirm={page.confirm}
        title={t('Send pictures to {{place}}?', { place: page.place })}
        message={whatFollows(t, page)}
        confirmText={t('Save')}
        variant="warning"
        isLoading={page.saving}
      />
      <ConfirmDialog
        isOpen={page.confirmRemove}
        onClose={() => page.setConfirmRemove(false)}
        onConfirm={page.remove}
        title={t('Remove provider')}
        message={t('This removes the provider and its key. No camera is described until you set another. The cameras keep their switches.')}
        confirmText={t('Remove')}
        isLoading={page.removing}
      />
    </div>
  );
}

function KeyRow({ page, look, control }: {
  page: VisionSettingsPageState;
  look: FormLook;
  control: { id: string; disabled: boolean; className: string };
}) {
  const { t } = useTranslation();
  const { keyState, provider, saved, value, change } = page;
  const link = 'text-accent underline disabled:opacity-50';
  const action = (text: string, key: string | null | undefined) => (
    <button type="button" disabled={control.disabled} onClick={() => change({ key })} className={link}>{text}</button>
  );
  if (keyState !== 'enter') {
    return (
      <div className={look.wide} role="group" aria-labelledby={`${control.id}-label`}>
        <div className={look.label} id={`${control.id}-label`}>{t('Key')}</div>
        <p className="min-w-0 flex-1 flex flex-wrap gap-x-3 text-sm text-fg">
          <span>{keyState === 'kept' ? t('A key is stored. It is never shown.') : t('The key is removed when you save.')}</span>
          {page.canEdit && (keyState === 'kept'
            ? <>{action(t('Replace key'), '')}{action(t('Remove key'), null)}</>
            : action(t('Keep key'), undefined))}
        </p>
      </div>
    );
  }
  const hint = page.keyLost ? t('The stored key was for another provider or address. Enter one for this.')
    : saved!.has_key ? action(t('Keep the stored key'), undefined)
      : provider!.needs_key ? undefined : t('Only if the server asks for one.');
  return (
    <Row look={look} id={control.id} label={t('Key')} error={page.errors.api_key} hint={hint}>
      <input {...control} type="password" dir="ltr" autoComplete="new-password" spellCheck={false} value={value.key ?? ''} onChange={(e) => change({ key: e.target.value })} />
    </Row>
  );
}

function TestPart({ page }: { page: VisionSettingsPageState }) {
  const { t, i18n } = useTranslation();
  const { result, testError } = page;
  const seconds = result && new Intl.NumberFormat(i18n.language, { style: 'unit', unit: 'second', maximumFractionDigits: 1 }).format(result.took_ms / 1000);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={page.test} disabled={page.busy}>
          {page.testing && <Loader2 size={13} className="animate-spin" aria-hidden />}
          {t('Test')}
        </Button>
        <span className="text-fg-muted">
          {t('Sends a drawn picture, never one from a camera.')}{page.provider?.needs_key && <> {t('The provider may charge for it.')}</>}
        </span>
      </div>
      <div role="status" className="space-y-1">
        {page.testing && <p className="text-fg-muted">{t('Waiting for an answer. This can take 30 seconds.')}</p>}
        {!page.testing && result?.ok && (
          <>
            <p className="text-ok">{t('It answered in {{seconds}}.', { seconds })}</p>
            <p><span className="text-fg-muted">{t('Answer:')}</span> <bdi className="break-words">{result.answer}</bdi></p>
            <p><span className="text-fg-muted">{t('The picture was:')}</span> <bdi>{result.picture}</bdi></p>
          </>
        )}
        {!page.testing && result && !result.ok && (
          <p className="text-danger">{t('The test failed.')} {result.error && testErrorText(t, result.error)}</p>
        )}
        {!page.testing && testError != null && (
          <p className="text-danger">
            {testError instanceof ApiClientError && testError.status === 409 ? t('Another test is running. Try again when it is done.') : apiErrorMessage(testError)}
          </p>
        )}
      </div>
    </div>
  );
}
