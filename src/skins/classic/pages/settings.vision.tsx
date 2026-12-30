import { useTranslation } from 'react-i18next';

import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { useOptionsTabs } from '@/features/settings/useOptionsTabs';
import { useSiteTitle } from '@/features/settings/useSiteTitle';
import { useVisionSettingsPage } from '@/features/zmnext/vision/useVisionSettingsPage';
import { VisionSettings } from '@/features/zmnext/vision/VisionSettings';
import { classicLook } from '../components/formLook';
import { OptionsRail } from '../components/settings/OptionsRail';
import { ClassicButton, ClassicToolbar } from '../components/settings/primitives';

/** Options → Event Descriptions. Legacy has no such tab, so it borrows the API tab's layout. */
export default function ClassicSettingsVisionPage() {
  const { t } = useTranslation();
  const page = useVisionSettingsPage();
  const tabs = useOptionsTabs();
  useSiteTitle(t('Event Descriptions'));

  return (
    <AppShell title={t('Event Descriptions')}>
      <main className="flex-1 p-4 overflow-auto bg-zinc-50">
        <div className="max-w-screen-2xl mx-auto space-y-4">
          <h1 className="text-xl text-zinc-800 font-semibold">{t('Options')}</h1>
          <div className="flex items-start gap-4">
            <OptionsRail tabs={tabs} active="vision" />
            <div className="flex-1 min-w-0 space-y-3">
              <RequirePerm feature="system" level="View" fallback="message">
                {page.canEdit && page.saved && (
                  <ClassicToolbar>
                    <ClassicButton tone="primary" onClick={page.save} disabled={!page.changed || page.busy}>{t('Save')}</ClassicButton>
                    <ClassicButton onClick={page.reset} disabled={!page.changed || page.busy}>{t('Reset')}</ClassicButton>
                  </ClassicToolbar>
                )}
                <QueryState isLoading={page.loading} isError={page.error != null && !page.missing} error={page.error} onRetry={page.refresh}>
                  <VisionSettings page={page} look={classicLook} />
                </QueryState>
              </RequirePerm>
            </div>
          </div>
        </div>
      </main>
    </AppShell>
  );
}
