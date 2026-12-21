import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { paths } from 'src/routes/paths';
import { usePathname } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { tKey, useTranslate } from 'src/locales';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

const P = paths.dashboard.purchasing;

const TABS = [
  {
    label: tKey('Purchase orders'),
    href: P.root,
    match: (path) => path === P.root || path.startsWith(`${P.root}/orders`),
  },
  { label: tKey('Suppliers'), href: P.suppliers },
  { label: tKey('Reorder'), href: P.reorder, permission: 'purchasing.manage' },
  { label: tKey('Returns'), href: P.returns },
];

export function PurchasingTabs({ sx }) {
  const { t } = useTranslate('purchasing');
  const pathname = usePathname();
  const { can } = usePermissions();

  const tabs = TABS.filter((tab) => !tab.permission || can(tab.permission));
  const current = tabs.find((tab) =>
    tab.match ? tab.match(pathname) : pathname.startsWith(tab.href)
  );

  return (
    <Tabs value={current?.href ?? false} variant="scrollable" sx={sx}>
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
