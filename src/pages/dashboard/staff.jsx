import { CONFIG } from 'src/global-config';

import { StaffListView } from 'src/sections/staff/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Staff - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="staff.view" hasContent>
        <StaffListView />
      </PermissionGuard>
    </>
  );
}
