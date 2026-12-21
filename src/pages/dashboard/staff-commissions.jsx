import { CONFIG } from 'src/global-config';

import { CommissionsView } from 'src/sections/payroll/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Commissions | Staff - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard
        permission={['commissions.view_own', 'commissions.view_all', 'payroll.view', 'payroll.run']}
        hasContent
      >
        <CommissionsView />
      </PermissionGuard>
    </>
  );
}
