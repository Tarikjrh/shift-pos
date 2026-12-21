import { paths } from 'src/routes/paths';

import { CONFIG } from 'src/global-config';

import { SvgColor } from 'src/components/svg-color';

import { STAFF_PERMISSIONS } from 'src/sections/staff/staff-tabs';
import { SETTINGS_PERMISSIONS } from 'src/sections/settings/settings-tabs';

// ----------------------------------------------------------------------

const icon = (name) => <SvgColor src={`${CONFIG.assetsDir}/assets/icons/navbar/${name}.svg`} />;

const ICONS = {
  dashboard: icon('ic-dashboard'),
  blank: icon('ic-blank'),
  settings: icon('ic-params'),
  staff: icon('ic-user'),
  product: icon('ic-product'),
  inventory: icon('ic-kanban'),
  purchasing: icon('ic-invoice'),
  clients: icon('ic-booking'),
  till: icon('ic-ecommerce'),
  sales: icon('ic-order'),
  reports: icon('ic-analytics'),
};

// ----------------------------------------------------------------------

/**
 * Navigation sections. Each item supports:
 * title, path, icon, info, caption, children, disabled, deepMatch,
 * permission: a permission key (or array: any of them). Hidden without it.
 *
 * The full POS navigation is laid out in docs/PLAN.md and is added phase by phase.
 */
export const navData = [
  {
    subheader: 'Overview',
    items: [
      {
        title: 'Dashboard',
        path: paths.dashboard.root,
        icon: ICONS.dashboard,
        permission: 'dashboard.view',
      },
      {
        title: 'Reports',
        path: paths.dashboard.reports.root,
        icon: ICONS.reports,
        permission: ['reports.view', 'reports.financial'],
        deepMatch: true,
      },
      { title: 'Blank', path: paths.dashboard.blank, icon: ICONS.blank },
    ],
  },
  {
    subheader: 'Catalog',
    items: [
      {
        title: 'Products',
        path: paths.dashboard.products.root,
        icon: ICONS.product,
        permission: 'products.view',
        deepMatch: true,
      },
    ],
  },
  {
    subheader: 'Sales',
    items: [
      {
        title: 'Till',
        path: paths.pos,
        icon: ICONS.till,
        permission: ['pos.sell', 'pos.register.open_close'],
      },
      {
        title: 'Sales',
        path: paths.dashboard.sales.root,
        icon: ICONS.sales,
        permission: ['sales.view_all', 'sales.view_own'],
        deepMatch: true,
      },
      {
        title: 'Clients',
        path: paths.dashboard.clients.root,
        icon: ICONS.clients,
        permission: 'clients.view',
        deepMatch: true,
      },
    ],
  },
  {
    subheader: 'Inventory',
    items: [
      {
        title: 'Stock',
        path: paths.dashboard.inventory.root,
        icon: ICONS.inventory,
        permission: ['stock.view', 'stock.count'],
        deepMatch: true,
      },
      {
        title: 'Purchasing',
        path: paths.dashboard.purchasing.root,
        icon: ICONS.purchasing,
        permission: 'purchasing.view',
        deepMatch: true,
      },
    ],
  },
  {
    subheader: 'Administration',
    items: [
      {
        title: 'Staff',
        path: paths.dashboard.staff,
        icon: ICONS.staff,
        permission: STAFF_PERMISSIONS,
        deepMatch: true,
      },
      {
        title: 'Settings',
        path: paths.dashboard.settings.root,
        icon: ICONS.settings,
        permission: SETTINGS_PERMISSIONS,
        deepMatch: true,
      },
    ],
  },
];
