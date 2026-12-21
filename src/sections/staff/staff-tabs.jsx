import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { paths } from 'src/routes/paths';
import { usePathname } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { tKey, useTranslate } from 'src/locales';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

export const STAFF_TABS = [
  { label: tKey('Team'), href: paths.dashboard.staff, permission: ['staff.view'] },
  {
    label: tKey('Time'),
    href: paths.dashboard.staffTime,
    permission: ['time.manage', 'time.clock'],
  },
  {
    label: tKey('Commissions'),
    href: paths.dashboard.staffCommissions,
    permission: ['commissions.view_own', 'commissions.view_all', 'payroll.view', 'payroll.run'],
  },
  {
    label: tKey('Payroll'),
    href: paths.dashboard.staffPayroll,
    permission: ['payroll.view', 'payroll.run'],
  },
  { label: tKey('Sign-ins'), href: paths.dashboard.staffSignIns, permission: ['audit.view'] },
];

/** Every permission that opens a Staff tab (for the nav item). */
export const STAFF_PERMISSIONS = [...new Set(STAFF_TABS.flatMap((tab) => tab.permission))];

export function StaffTabs({ sx }) {
  const { t } = useTranslate('staff');
  const pathname = usePathname();
  const { canAny } = usePermissions();

  const tabs = STAFF_TABS.filter((tab) => canAny(tab.permission));
  if (tabs.length < 2) return null;

  const current = [...tabs].reverse().find((tab) => pathname.startsWith(tab.href));

  return (
    <Tabs value={current?.href ?? false} sx={sx}>
      {tabs.map((tab) => (
        <Tab
          key={tab.href}
          component={RouterLink}
          href={tab.href}
          value={tab.href}
          label={t(tab.label)}
        />
      ))}
    </Tabs>
  );
}
