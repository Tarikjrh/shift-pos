import { Navigate } from 'react-router';

import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';

import { paths } from 'src/routes/paths';
import { usePathname } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { useTranslate } from 'src/locales';
import { DashboardContent } from 'src/layouts/dashboard';

import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { usePermissions } from 'src/auth/hooks';
import { PermissionGuard } from 'src/auth/guard';

import { SETTINGS_TABS, SETTINGS_PERMISSIONS } from './settings-tabs';

// ----------------------------------------------------------------------

export function SettingsLayout({ children }) {
  const { t } = useTranslate('settings');
  const pathname = usePathname();
  const { canAny } = usePermissions();

  const tabs = SETTINGS_TABS.filter((tab) => canAny(tab.permission));
  const current = tabs.find((tab) => pathname.startsWith(tab.href));

  // /dashboard/settings -> first page the user may open
  if (pathname.replace(/\/$/, '') === paths.dashboard.settings.root && tabs.length) {
    return <Navigate to={tabs[0].href} replace />;
  }

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Settings')}
        links={[{ name: t('Dashboard'), href: paths.dashboard.root }, { name: t('Settings') }]}
        sx={{ mb: 3 }}
      />

      <PermissionGuard permission={SETTINGS_PERMISSIONS} hasContent>
        <Tabs value={current?.href ?? false} sx={{ mb: { xs: 3, md: 5 } }}>
          {tabs.map((tab) => (
            <Tab
              key={tab.href}
              component={RouterLink}
              value={tab.href}
              href={tab.href}
              label={t(tab.label)}
              icon={<Iconify width={24} icon={tab.icon} />}
              iconPosition="start"
            />
          ))}
        </Tabs>

        {current ? (
          <PermissionGuard permission={current.permission} hasContent>
            {children}
          </PermissionGuard>
        ) : (
          children
        )}
      </PermissionGuard>
    </DashboardContent>
  );
}
