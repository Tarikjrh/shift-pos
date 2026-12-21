import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';
import { usePathname, useSearchParams } from 'src/routes/hooks';

import { tKey, useTranslate } from 'src/locales';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

const LOW_STOCK = `${paths.dashboard.inventory.root}?status=reorder`;

const TABS = [
  {
    label: tKey('Stock'),
    href: paths.dashboard.inventory.root,
    exact: true,
    permission: 'stock.view',
  },
  { label: tKey('Low stock'), href: LOW_STOCK, permission: 'stock.view' },
  { label: tKey('Movements'), href: paths.dashboard.inventory.movements, permission: 'stock.view' },
  {
    label: tKey('Adjustments'),
    href: paths.dashboard.inventory.adjustments,
    permission: 'stock.view',
  },
  { label: tKey('Transfers'), href: paths.dashboard.inventory.transfers, permission: 'stock.view' },
  {
    label: tKey('Counts'),
    href: paths.dashboard.inventory.counts,
    permission: ['stock.view', 'stock.count'],
  },
];

export function InventoryTabs({ sx }) {
  const { t } = useTranslate('inventory');
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { can, canAny } = usePermissions();

  const tabs = TABS.filter((tab) =>
    Array.isArray(tab.permission) ? canAny(tab.permission) : can(tab.permission)
  );

  const current = (() => {
    if (pathname === paths.dashboard.inventory.root) {
      return searchParams.get('status') === 'reorder' ? LOW_STOCK : paths.dashboard.inventory.root;
    }
    return tabs.find((tab) => !tab.exact && tab.href !== LOW_STOCK && pathname.startsWith(tab.href))
      ?.href;
  })();

  return (
    <Tabs
      value={tabs.some((tab) => tab.href === current) ? current : false}
      variant="scrollable"
      sx={sx}
    >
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
