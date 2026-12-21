import { paths } from 'src/routes/paths';

// i18n-namespace: settings
import { tKey } from 'src/locales/t-key';

// ----------------------------------------------------------------------

/** Settings pages, each shown only with its permission (any of the list). Labels: t(tab.label). */
export const SETTINGS_TABS = [
  {
    label: tKey('Business & branding'),
    icon: 'solar:shop-2-bold-duotone',
    href: paths.dashboard.settings.business,
    permission: ['settings.manage'],
  },
  {
    label: tKey('Currencies & rates'),
    icon: 'solar:dollar-bold-duotone',
    href: paths.dashboard.settings.currencies,
    permission: ['rates.manage', 'currencies.manage'],
  },
  {
    label: tKey('Taxes'),
    icon: 'solar:bill-list-bold-duotone',
    href: paths.dashboard.settings.taxes,
    permission: ['settings.manage'],
  },
  {
    label: tKey('Roles & permissions'),
    icon: 'solar:shield-user-bold-duotone',
    href: paths.dashboard.settings.roles,
    permission: ['roles.manage'],
  },
  {
    label: tKey('Tills'),
    icon: 'solar:monitor-smartphone-bold-duotone',
    href: paths.dashboard.settings.tills,
    permission: ['registers.manage'],
  },
  {
    // this computer's printer, drawer and scanner (kept on the device)
    label: tKey('Hardware'),
    icon: 'solar:printer-minimalistic-bold',
    href: paths.dashboard.settings.hardware,
    permission: ['registers.manage'],
  },
  {
    label: tKey('Locations'),
    icon: 'solar:map-point-bold-duotone',
    href: paths.dashboard.settings.locations,
    permission: ['locations.manage'],
  },
  {
    // unexpected errors the app reported (src/monitoring)
    label: tKey('App errors'),
    icon: 'solar:danger-triangle-bold',
    href: paths.dashboard.settings.errors,
    permission: ['audit.view'],
  },
];

export const SETTINGS_PERMISSIONS = [...new Set(SETTINGS_TABS.flatMap((tab) => tab.permission))];
