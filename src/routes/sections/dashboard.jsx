import { Outlet } from 'react-router';
import { lazy, Suspense } from 'react';

import { CONFIG } from 'src/global-config';
import { DashboardLayout } from 'src/layouts/dashboard';

import { LoadingScreen } from 'src/components/loading-screen';

import { SettingsLayout } from 'src/sections/settings/settings-layout';

import { AuthGuard, SetupGate } from 'src/auth/guard';

import { usePathname } from '../hooks';

// ----------------------------------------------------------------------

const IndexPage = lazy(() => import('src/pages/dashboard'));
const BlankPage = lazy(() => import('src/pages/dashboard/blank'));
// Staff
const StaffListPage = lazy(() => import('src/pages/dashboard/staff'));
const StaffSignInsPage = lazy(() => import('src/pages/dashboard/staff-sign-ins'));
// Settings
const SettingsBusinessPage = lazy(() => import('src/pages/dashboard/settings/business'));
const SettingsCurrenciesPage = lazy(() => import('src/pages/dashboard/settings/currencies'));
const SettingsLocationsPage = lazy(() => import('src/pages/dashboard/settings/locations'));
const SettingsRolesPage = lazy(() => import('src/pages/dashboard/settings/roles'));
const SettingsTillsPage = lazy(() => import('src/pages/dashboard/settings/tills'));

// ----------------------------------------------------------------------

function SuspenseOutlet() {
  const pathname = usePathname();
  return (
    <Suspense key={pathname} fallback={<LoadingScreen />}>
      <Outlet />
    </Suspense>
  );
}

const settingsLayout = () => (
  <SettingsLayout>
    <SuspenseOutlet />
  </SettingsLayout>
);

const dashboardLayout = () => (
  <DashboardLayout>
    <SuspenseOutlet />
  </DashboardLayout>
);

export const dashboardRoutes = [
  {
    path: 'dashboard',
    element: CONFIG.auth.skip ? (
      dashboardLayout()
    ) : (
      <AuthGuard>
        <SetupGate>{dashboardLayout()}</SetupGate>
      </AuthGuard>
    ),
    children: [
      { index: true, element: <IndexPage /> },
      { path: 'blank', element: <BlankPage /> },
      { path: 'staff', element: <StaffListPage /> },
      { path: 'staff/sign-ins', element: <StaffSignInsPage /> },
      {
        path: 'settings',
        element: settingsLayout(),
        children: [
          { index: true, element: null },
          { path: 'business', element: <SettingsBusinessPage /> },
          { path: 'currencies', element: <SettingsCurrenciesPage /> },
          { path: 'locations', element: <SettingsLocationsPage /> },
          { path: 'roles', element: <SettingsRolesPage /> },
          { path: 'tills', element: <SettingsTillsPage /> },
        ],
      },
    ],
  },
];
