import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';
import { usePathname, useSearchParams } from 'src/routes/hooks';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

const LOW_STOCK = `${paths.dashboard.inventory.root}?status=reorder`;

const TABS = [
  { label: 'Stock', href: paths.dashboard.inventory.root, exact: true, permission: 'stock.view' },
  { label: 'Low stock', href: LOW_STOCK, permission: 'stock.view' },
  { label: 'Movements', href: paths.dashboard.inventory.movements, permission: 'stock.view' },
  { label: 'Adjustments', href: paths.dashboard.inventory.adjustments, permission: 'stock.view' },
  { label: 'Transfers', href: paths.dashboard.inventory.transfers, permission: 'stock.view' },
  {
    label: 'Counts',
    href: paths.dashboard.inventory.counts,
    permission: ['stock.view', 'stock.count'],
  },
];

export function InventoryTabs({ sx }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { can, canAny } = usePermissions();

  const tabs = TABS.filter((t) =>
    Array.isArray(t.permission) ? canAny(t.permission) : can(t.permission)
  );

  const current = (() => {
    if (pathname === paths.dashboard.inventory.root) {
      return searchParams.get('status') === 'reorder' ? LOW_STOCK : paths.dashboard.inventory.root;
    }
    return tabs.find((t) => !t.exact && t.href !== LOW_STOCK && pathname.startsWith(t.href))?.href;
  })();

  return (
    <Tabs
      value={tabs.some((t) => t.href === current) ? current : false}
      variant="scrollable"
      sx={sx}
    >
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
