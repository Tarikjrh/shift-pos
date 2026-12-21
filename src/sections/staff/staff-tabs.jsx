import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { paths } from 'src/routes/paths';
import { usePathname } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

export const STAFF_TABS = [
  { label: 'Team', href: paths.dashboard.staff, permission: ['staff.view'] },
  { label: 'Time', href: paths.dashboard.staffTime, permission: ['time.manage', 'time.clock'] },
  {
    label: 'Commissions',
    href: paths.dashboard.staffCommissions,
    permission: ['commissions.view_own', 'commissions.view_all', 'payroll.view', 'payroll.run'],
  },
  {
    label: 'Payroll',
    href: paths.dashboard.staffPayroll,
    permission: ['payroll.view', 'payroll.run'],
  },
  { label: 'Sign-ins', href: paths.dashboard.staffSignIns, permission: ['audit.view'] },
];

/** Every permission that opens a Staff tab (for the nav item). */
export const STAFF_PERMISSIONS = [...new Set(STAFF_TABS.flatMap((t) => t.permission))];

export function StaffTabs({ sx }) {
  const pathname = usePathname();
  const { canAny } = usePermissions();

  const tabs = STAFF_TABS.filter((t) => canAny(t.permission));
  if (tabs.length < 2) return null;

  const current = [...tabs].reverse().find((t) => pathname.startsWith(t.href));

  return (
    <Tabs value={current?.href ?? false} sx={sx}>
      {tabs.map((tab) => (
        <Tab
          key={tab.href}
          component={RouterLink}
          href={tab.href}
          value={tab.href}
          label={tab.label}
        />
      ))}
    </Tabs>
  );
}
