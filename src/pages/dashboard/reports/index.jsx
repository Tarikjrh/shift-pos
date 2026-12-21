import { CONFIG } from 'src/global-config';

import { ReportsView } from 'src/sections/report/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Reports - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission={['reports.view', 'reports.financial']} hasContent>
        <ReportsView />
      </PermissionGuard>
    </>
  );
}
