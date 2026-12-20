import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { paths } from 'src/routes/paths';
import { usePathname } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

const TABS = [
  { label: 'Team', href: paths.dashboard.staff, permission: 'staff.view' },
  { label: 'Sign-ins', href: paths.dashboard.staffSignIns, permission: 'audit.view' },
];

export function StaffTabs({ sx }) {
  const pathname = usePathname();
  const { can } = usePermissions();

  const tabs = TABS.filter((t) => can(t.permission));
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
