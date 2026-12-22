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
// Reports
const ReportsPage = lazy(() => import('src/pages/dashboard/reports'));
const ReportPage = lazy(() => import('src/pages/dashboard/reports/report'));
// Staff
const StaffListPage = lazy(() => import('src/pages/dashboard/staff'));
const StaffSignInsPage = lazy(() => import('src/pages/dashboard/staff-sign-ins'));
const StaffTimePage = lazy(() => import('src/pages/dashboard/staff-time'));
const StaffCommissionsPage = lazy(() => import('src/pages/dashboard/staff-commissions'));
const StaffCommissionRulesPage = lazy(() => import('src/pages/dashboard/staff-commission-rules'));
const StaffPayrollPage = lazy(() => import('src/pages/dashboard/staff-payroll'));
const StaffPayrollRunPage = lazy(() => import('src/pages/dashboard/staff-payroll-run'));
const StaffPayAdjustmentsPage = lazy(() => import('src/pages/dashboard/staff-pay-adjustments'));
// Catalog
const ProductListPage = lazy(() => import('src/pages/dashboard/products/list'));
const ProductEditPage = lazy(() => import('src/pages/dashboard/products/edit'));
const CategoriesPage = lazy(() => import('src/pages/dashboard/products/categories'));
const BrandsPage = lazy(() => import('src/pages/dashboard/products/brands'));
// Inventory
const StockPage = lazy(() => import('src/pages/dashboard/inventory/stock'));
const MovementsPage = lazy(() => import('src/pages/dashboard/inventory/movements'));
const AdjustmentsPage = lazy(() => import('src/pages/dashboard/inventory/adjustments'));
const AdjustmentNewPage = lazy(() => import('src/pages/dashboard/inventory/adjustment-new'));
const TransfersPage = lazy(() => import('src/pages/dashboard/inventory/transfers'));
const TransferNewPage = lazy(() => import('src/pages/dashboard/inventory/transfer-new'));
const TransferEditPage = lazy(() => import('src/pages/dashboard/inventory/transfer-edit'));
const TransferDetailPage = lazy(() => import('src/pages/dashboard/inventory/transfer-detail'));
const CountsPage = lazy(() => import('src/pages/dashboard/inventory/counts'));
const CountDetailPage = lazy(() => import('src/pages/dashboard/inventory/count-detail'));
// Purchasing
const SaleListPage = lazy(() => import('src/pages/dashboard/sales/list'));
const SaleDetailPage = lazy(() => import('src/pages/dashboard/sales/detail'));
const ClientListPage = lazy(() => import('src/pages/dashboard/clients/list'));
const ClientDetailPage = lazy(() => import('src/pages/dashboard/clients/detail'));
const PurchaseOrdersPage = lazy(() => import('src/pages/dashboard/purchasing/orders'));
const PurchaseOrderNewPage = lazy(() => import('src/pages/dashboard/purchasing/order-new'));
const PurchaseOrderEditPage = lazy(() => import('src/pages/dashboard/purchasing/order-edit'));
const PurchaseOrderDetailPage = lazy(() => import('src/pages/dashboard/purchasing/order-detail'));
const SuppliersPage = lazy(() => import('src/pages/dashboard/purchasing/suppliers'));
const SupplierDetailPage = lazy(() => import('src/pages/dashboard/purchasing/supplier-detail'));
const ReorderPage = lazy(() => import('src/pages/dashboard/purchasing/reorder'));
const PurchaseReturnsPage = lazy(() => import('src/pages/dashboard/purchasing/returns'));
const PurchaseReturnNewPage = lazy(() => import('src/pages/dashboard/purchasing/return-new'));
// Expenses
const ExpenseListPage = lazy(() => import('src/pages/dashboard/expenses/list'));
const RecurringExpensesPage = lazy(() => import('src/pages/dashboard/expenses/recurring'));
const ExpenseCategoriesPage = lazy(() => import('src/pages/dashboard/expenses/categories'));
// Settings
const SettingsBusinessPage = lazy(() => import('src/pages/dashboard/settings/business'));
const SettingsCurrenciesPage = lazy(() => import('src/pages/dashboard/settings/currencies'));
const SettingsLocationsPage = lazy(() => import('src/pages/dashboard/settings/locations'));
const SettingsRolesPage = lazy(() => import('src/pages/dashboard/settings/roles'));
const SettingsTillsPage = lazy(() => import('src/pages/dashboard/settings/tills'));
const SettingsHardwarePage = lazy(() => import('src/pages/dashboard/settings/hardware'));
const SettingsTaxesPage = lazy(() => import('src/pages/dashboard/settings/taxes'));
const SettingsAppErrorsPage = lazy(() => import('src/pages/dashboard/settings/app-errors'));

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
      { path: 'reports', element: <ReportsPage /> },
      { path: 'reports/:key', element: <ReportPage /> },
      { path: 'staff', element: <StaffListPage /> },
      { path: 'staff/sign-ins', element: <StaffSignInsPage /> },
      { path: 'staff/time', element: <StaffTimePage /> },
      { path: 'staff/commissions', element: <StaffCommissionsPage /> },
      { path: 'staff/commissions/rules', element: <StaffCommissionRulesPage /> },
      { path: 'staff/payroll', element: <StaffPayrollPage /> },
      { path: 'staff/payroll/runs/:id', element: <StaffPayrollRunPage /> },
      { path: 'staff/payroll/adjustments', element: <StaffPayAdjustmentsPage /> },
      { path: 'products', element: <ProductListPage /> },
      { path: 'products/categories', element: <CategoriesPage /> },
      { path: 'products/brands', element: <BrandsPage /> },
      { path: 'products/new', element: <ProductEditPage /> },
      { path: 'products/:id', element: <ProductEditPage /> },
      { path: 'inventory', element: <StockPage /> },
      { path: 'inventory/movements', element: <MovementsPage /> },
      { path: 'inventory/adjustments', element: <AdjustmentsPage /> },
      { path: 'inventory/adjustments/new', element: <AdjustmentNewPage /> },
      { path: 'inventory/transfers', element: <TransfersPage /> },
      { path: 'inventory/transfers/new', element: <TransferNewPage /> },
      { path: 'inventory/transfers/:id', element: <TransferDetailPage /> },
      { path: 'inventory/transfers/:id/edit', element: <TransferEditPage /> },
      { path: 'inventory/counts', element: <CountsPage /> },
      { path: 'inventory/counts/:id', element: <CountDetailPage /> },
      { path: 'sales', element: <SaleListPage /> },
      { path: 'sales/:id', element: <SaleDetailPage /> },
      { path: 'clients', element: <ClientListPage /> },
      { path: 'clients/:id', element: <ClientDetailPage /> },
      { path: 'purchasing', element: <PurchaseOrdersPage /> },
      { path: 'purchasing/orders/new', element: <PurchaseOrderNewPage /> },
      { path: 'purchasing/orders/:id', element: <PurchaseOrderDetailPage /> },
      { path: 'purchasing/orders/:id/edit', element: <PurchaseOrderEditPage /> },
      { path: 'purchasing/suppliers', element: <SuppliersPage /> },
      { path: 'purchasing/suppliers/:id', element: <SupplierDetailPage /> },
      { path: 'purchasing/reorder', element: <ReorderPage /> },
      { path: 'purchasing/returns', element: <PurchaseReturnsPage /> },
      { path: 'purchasing/returns/new', element: <PurchaseReturnNewPage /> },
      { path: 'expenses', element: <ExpenseListPage /> },
      { path: 'expenses/recurring', element: <RecurringExpensesPage /> },
      { path: 'expenses/categories', element: <ExpenseCategoriesPage /> },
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
          { path: 'hardware', element: <SettingsHardwarePage /> },
          { path: 'taxes', element: <SettingsTaxesPage /> },
          { path: 'errors', element: <SettingsAppErrorsPage /> },
        ],
      },
    ],
  },
];
