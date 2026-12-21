import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { OverviewView } from 'src/sections/overview/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('reports');

  return (
    <>
      <title>{`${t('Dashboard')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="dashboard.view" hasContent>
        <OverviewView />
      </PermissionGuard>
    </>
  );
}
