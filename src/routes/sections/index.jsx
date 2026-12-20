import { lazy } from 'react';
import { Navigate } from 'react-router';

import { CONFIG } from 'src/global-config';

import { posRoutes } from './pos';
import { authRoutes } from './auth';
import { tillRoutes } from './till';
import { errorRoutes } from './error';
import { setupRoutes } from './setup';
import { dashboardRoutes } from './dashboard';

// ----------------------------------------------------------------------

const Page404 = lazy(() => import('src/pages/error/404'));

export const routesSection = [
  { path: '/', element: <Navigate to={CONFIG.auth.redirectPath} replace /> },

  // Auth
  ...authRoutes,

  // First-run setup
  ...setupRoutes,

  // Till sign-in (PIN) and the sale screen
  ...tillRoutes,
  ...posRoutes,

  // Dashboard
  ...dashboardRoutes,

  // Errors
  ...errorRoutes,

  // No match
  { path: '*', element: <Page404 /> },
];
