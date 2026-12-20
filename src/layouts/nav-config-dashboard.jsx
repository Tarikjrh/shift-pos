import { paths } from 'src/routes/paths';

import { CONFIG } from 'src/global-config';

import { SvgColor } from 'src/components/svg-color';

// ----------------------------------------------------------------------

const icon = (name) => <SvgColor src={`${CONFIG.assetsDir}/assets/icons/navbar/${name}.svg`} />;

const ICONS = {
  dashboard: icon('ic-dashboard'),
  blank: icon('ic-blank'),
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
      { title: 'Blank', path: paths.dashboard.blank, icon: ICONS.blank },
    ],
  },
];
