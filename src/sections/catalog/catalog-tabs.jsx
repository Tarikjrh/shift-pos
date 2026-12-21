import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { paths } from 'src/routes/paths';
import { usePathname } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { tKey, useTranslate } from 'src/locales';

// ----------------------------------------------------------------------

const TABS = [
  { label: tKey('Products & services'), href: paths.dashboard.products.root, exact: true },
  { label: tKey('Categories'), href: paths.dashboard.products.categories },
  { label: tKey('Brands'), href: paths.dashboard.products.brands },
];

export function CatalogTabs({ sx }) {
  const { t } = useTranslate('catalog');
  const pathname = usePathname();
  const current = TABS.find((tab) =>
    tab.exact ? pathname === tab.href : pathname.startsWith(tab.href)
  );

  return (
    <Tabs value={current?.href ?? false} sx={sx}>
      {TABS.map((tab) => (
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
