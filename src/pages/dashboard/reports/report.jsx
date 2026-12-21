import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { ReportView } from 'src/sections/report/view';
import { REPORTS_BY_KEY } from 'src/sections/report/report-defs';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('reports');
  const { key } = useParams();
  const def = REPORTS_BY_KEY[key];
  const title = def ? t(def.title) : t('Report');

  return (
    <>
      <title>{`${title} | ${t('Reports')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={['reports.view', 'reports.financial']} hasContent>
        <ReportView key={key} reportKey={key} />
      </PermissionGuard>
    </>
  );
}
