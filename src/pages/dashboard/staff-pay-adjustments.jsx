import { CONFIG } from 'src/global-config';

import { PayAdjustmentsView } from 'src/sections/payroll/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Bonuses, deductions & advances | Staff - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission={['payroll.view', 'payroll.run']} hasContent>
        <PayAdjustmentsView />
      </PermissionGuard>
    </>
  );
}
