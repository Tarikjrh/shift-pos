import { CONFIG } from 'src/global-config';

import { StaffSignInsView } from 'src/sections/staff/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Sign-ins | Staff - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="audit.view" hasContent>
        <StaffSignInsView />
      </PermissionGuard>
    </>
  );
}
