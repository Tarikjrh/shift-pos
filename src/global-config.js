import { paths } from 'src/routes/paths';

import packageJson from '../package.json';

// ----------------------------------------------------------------------

export const CONFIG = {
  appName: 'Shift POS',
  appVersion: packageJson.version,
  assetsDir: import.meta.env.VITE_ASSETS_DIR ?? '',
  /**
   * Auth (Supabase). Which Supabase project to use comes from src/tenant.
   * skip: true bypasses the AuthGuard (local UI work without a backend).
   */
  auth: {
    skip: false,
    redirectPath: paths.dashboard.root,
  },
};
