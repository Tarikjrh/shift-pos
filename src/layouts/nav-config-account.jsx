import { paths } from 'src/routes/paths';

import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

// TODO(phase-1): point these at the staff profile / PIN pages once they exist.
export const _account = [
  {
    label: 'Dashboard',
    href: paths.dashboard.root,
    icon: <Iconify icon="solar:home-angle-bold-duotone" />,
  },
];
