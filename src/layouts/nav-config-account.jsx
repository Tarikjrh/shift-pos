// i18n-namespace: nav
import { paths } from 'src/routes/paths';

import { tKey } from 'src/locales/t-key';

import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

// TODO(phase-1): point these at the staff profile / PIN pages once they exist.
export const _account = [
  {
    label: tKey('Dashboard'),
    href: paths.dashboard.root,
    icon: <Iconify icon="solar:home-angle-bold-duotone" />,
  },
];
