import { lazy, Suspense } from 'react';

import { AuthCenteredLayout } from 'src/layouts/auth-centered';

import { SplashScreen } from 'src/components/loading-screen';

import { AuthGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const SetupPage = lazy(() => import('src/pages/setup'));

export const setupRoutes = [
  {
    path: 'setup',
    element: (
      <AuthGuard>
        <AuthCenteredLayout>
          <Suspense fallback={<SplashScreen />}>
            <SetupPage />
          </Suspense>
        </AuthCenteredLayout>
      </AuthGuard>
    ),
  },
];
