import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';

import { ReportView } from 'src/sections/report/view';
import { REPORTS_BY_KEY } from 'src/sections/report/report-defs';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { key } = useParams();
  const title = REPORTS_BY_KEY[key]?.title ?? 'Report';

  return (
    <>
      <title>{`${title} | Reports - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={['reports.view', 'reports.financial']} hasContent>
        <ReportView key={key} reportKey={key} />
      </PermissionGuard>
    </>
  );
}
