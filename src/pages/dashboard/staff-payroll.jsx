import { CONFIG } from 'src/global-config';

import { PayrollRunsView } from 'src/sections/payroll/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Payroll | Staff - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission={['payroll.view', 'payroll.run']} hasContent>
        <PayrollRunsView />
      </PermissionGuard>
    </>
  );
}
