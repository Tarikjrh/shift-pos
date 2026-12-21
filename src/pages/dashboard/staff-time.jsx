import { CONFIG } from 'src/global-config';

import { TimeView } from 'src/sections/payroll/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Time | Staff - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission={['time.manage', 'time.clock']} hasContent>
        <TimeView />
      </PermissionGuard>
    </>
  );
}
