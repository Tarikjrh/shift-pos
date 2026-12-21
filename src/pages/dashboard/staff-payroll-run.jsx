import { CONFIG } from 'src/global-config';

import { PayrollRunView } from 'src/sections/payroll/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Payroll run | Staff - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission={['payroll.view', 'payroll.run']} hasContent>
        <PayrollRunView />
      </PermissionGuard>
    </>
  );
}
