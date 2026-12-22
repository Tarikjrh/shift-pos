// i18n-namespace: nav
import { paths } from 'src/routes/paths';

import { tKey } from 'src/locales/t-key';
import { CONFIG } from 'src/global-config';

import { SvgColor } from 'src/components/svg-color';

import { STAFF_PERMISSIONS } from 'src/sections/staff/staff-tabs';
import { EXPENSE_PERMISSIONS } from 'src/sections/expense/expense-shared';
import { SETTINGS_PERMISSIONS } from 'src/sections/settings/settings-tabs';

// ----------------------------------------------------------------------

const icon = (name) => <SvgColor src={`${CONFIG.assetsDir}/assets/icons/navbar/${name}.svg`} />;

const ICONS = {
  dashboard: icon('ic-dashboard'),
  settings: icon('ic-settings'),
  staff: icon('ic-user'),
  product: icon('ic-product'),
  inventory: icon('ic-kanban'),
  purchasing: icon('ic-invoice'),
  clients: icon('ic-booking'),
  till: icon('ic-ecommerce'),
  sales: icon('ic-order'),
  reports: icon('ic-analytics'),
  expenses: icon('ic-banking'),
};

// ----------------------------------------------------------------------

/**
 * Navigation sections. Each item supports:
 * title, path, icon, info, caption, children, disabled, deepMatch,
 * permission: a permission key (or array: any of them). Hidden without it.
 * Titles and subheaders are English keys marked with tKey (nav namespace): the dashboard layout translates them.
 *
 * The full POS navigation is laid out in docs/PLAN.md and is added phase by phase.
 */
export const navData = [
  {
    subheader: tKey('Overview'),
    items: [
      {
        title: tKey('Dashboard'),
        path: paths.dashboard.root,
        icon: ICONS.dashboard,
        permission: 'dashboard.view',
      },
      {
        title: tKey('Reports'),
        path: paths.dashboard.reports.root,
        icon: ICONS.reports,
        permission: ['reports.view', 'reports.financial'],
        deepMatch: true,
      },
    ],
  },
  {
    subheader: tKey('Catalog'),
    items: [
      {
        title: tKey('Products'),
        path: paths.dashboard.products.root,
        icon: ICONS.product,
        permission: 'products.view',
        deepMatch: true,
      },
    ],
  },
  {
    subheader: tKey('Sales'),
    items: [
      {
        title: tKey('Till'),
        path: paths.pos,
        icon: ICONS.till,
        permission: ['pos.sell', 'pos.register.open_close'],
      },
      {
        title: tKey('Sales'),
        path: paths.dashboard.sales.root,
        icon: ICONS.sales,
        permission: ['sales.view_all', 'sales.view_own'],
        deepMatch: true,
      },
      {
        title: tKey('Clients'),
        path: paths.dashboard.clients.root,
        icon: ICONS.clients,
        permission: 'clients.view',
        deepMatch: true,
      },
    ],
  },
  {
    subheader: tKey('Inventory'),
    items: [
      {
        title: tKey('Stock'),
        path: paths.dashboard.inventory.root,
        icon: ICONS.inventory,
        permission: ['stock.view', 'stock.count'],
        deepMatch: true,
      },
      {
        title: tKey('Purchasing'),
        path: paths.dashboard.purchasing.root,
        icon: ICONS.purchasing,
        permission: 'purchasing.view',
        deepMatch: true,
      },
    ],
  },
  {
    subheader: tKey('Administration'),
    items: [
      {
        title: tKey('Expenses'),
        path: paths.dashboard.expenses.root,
        icon: ICONS.expenses,
        permission: EXPENSE_PERMISSIONS,
        deepMatch: true,
      },
      {
        title: tKey('Staff'),
        path: paths.dashboard.staff,
        icon: ICONS.staff,
        permission: STAFF_PERMISSIONS,
        deepMatch: true,
      },
      {
        title: tKey('Settings'),
        path: paths.dashboard.settings.root,
        icon: ICONS.settings,
        permission: SETTINGS_PERMISSIONS,
        deepMatch: true,
      },
    ],
  },
];
