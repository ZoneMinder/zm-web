import { useTranslation } from 'react-i18next';
import { AppShell } from '@/skins/AppShell';
import { Button } from '@/components/common/Button';
import { QueryState } from '@/components/common/QueryState';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { useSiteTitle } from '@/features/settings/useSiteTitle';
import { MODERN_LOOK } from '@/features/zmnext/schema/formLook';
import { useVisionSettingsPage } from '@/features/zmnext/vision/useVisionSettingsPage';
import { VisionSettings } from '@/features/zmnext/vision/VisionSettings';

/** Settings → Event Descriptions: the vision model provider for the whole server. */
export default function SettingsVisionPage() {
  const { t } = useTranslation();
  const page = useVisionSettingsPage();
  useSiteTitle(t('Event Descriptions'));

  return (
    <AppShell title={t('Event Descriptions')}>
      <main className="flex-1 p-6 overflow-auto">
        <RequirePerm feature="system" level="View" fallback="message">
          <div className="mx-auto w-full max-w-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-medium text-fg">{t('Event Descriptions')}</h2>
              {page.canEdit && page.saved && (
                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={page.reset} disabled={!page.changed || page.busy}>{t('Reset')}</Button>
                  <Button size="sm" variant="primary" onClick={page.save} disabled={!page.changed || page.busy}>{t('Save')}</Button>
                </div>
              )}
            </div>
            <QueryState isLoading={page.loading} isError={page.error != null && !page.missing} error={page.error} onRetry={page.refresh}>
              <VisionSettings page={page} look={MODERN_LOOK} />
            </QueryState>
          </div>
        </RequirePerm>
      </main>
    </AppShell>
  );
}
