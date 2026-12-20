import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { paths } from 'src/routes/paths';
import { usePathname } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

const P = paths.dashboard.purchasing;

const TABS = [
  {
    label: 'Purchase orders',
    href: P.root,
    match: (path) => path === P.root || path.startsWith(`${P.root}/orders`),
  },
  { label: 'Suppliers', href: P.suppliers },
  { label: 'Reorder', href: P.reorder, permission: 'purchasing.manage' },
  { label: 'Returns', href: P.returns },
];

export function PurchasingTabs({ sx }) {
  const pathname = usePathname();
  const { can } = usePermissions();

  const tabs = TABS.filter((t) => !t.permission || can(t.permission));
  const current = tabs.find((t) => (t.match ? t.match(pathname) : pathname.startsWith(t.href)));

  return (
    <Tabs value={current?.href ?? false} variant="scrollable" sx={sx}>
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
