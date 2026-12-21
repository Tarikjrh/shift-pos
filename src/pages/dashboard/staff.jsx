import { Navigate } from 'react-router';

import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { StaffListView } from 'src/sections/staff/view';
import { STAFF_TABS } from 'src/sections/staff/staff-tabs';

import { usePermissions } from 'src/auth/hooks';
import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('staff');
  const { can, canAny } = usePermissions();

  // people who can't see the team land on the first Staff tab they can open (e.g. their time)
  const firstTab = STAFF_TABS.find((tab) => canAny(tab.permission));
  if (!can('staff.view') && firstTab && firstTab.href !== STAFF_TABS[0].href) {
    return <Navigate to={firstTab.href} replace />;
  }

  return (
    <>
      <title>{`${t('Staff')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="staff.view" hasContent>
        <StaffListView />
      </PermissionGuard>
    </>
  );
}
