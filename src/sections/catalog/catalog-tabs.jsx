import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { paths } from 'src/routes/paths';
import { usePathname } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

// ----------------------------------------------------------------------

const TABS = [
  { label: 'Products & services', href: paths.dashboard.products.root, exact: true },
  { label: 'Categories', href: paths.dashboard.products.categories },
  { label: 'Brands', href: paths.dashboard.products.brands },
];

export function CatalogTabs({ sx }) {
  const pathname = usePathname();
  const current = TABS.find((t) => (t.exact ? pathname === t.href : pathname.startsWith(t.href)));

  return (
    <Tabs value={current?.href ?? false} sx={sx}>
      {TABS.map((tab) => (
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
