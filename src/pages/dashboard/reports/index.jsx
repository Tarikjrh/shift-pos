import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { ReportsView } from 'src/sections/report/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('reports');

  return (
    <>
      <title>{`${t('Reports')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={['reports.view', 'reports.financial']} hasContent>
        <ReportsView />
      </PermissionGuard>
    </>
  );
}
