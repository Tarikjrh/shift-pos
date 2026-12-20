import { lazy, Suspense } from 'react';

import { SplashScreen } from 'src/components/loading-screen';

import { AuthGuard, SetupGate } from 'src/auth/guard';

// ----------------------------------------------------------------------

const PosPage = lazy(() => import('src/pages/pos'));

/** The till's sale screen: full screen, outside the back-office layout. */
export const posRoutes = [
  {
    path: 'pos',
    element: (
      <AuthGuard>
        <SetupGate>
          <Suspense fallback={<SplashScreen />}>
            <PosPage />
          </Suspense>
        </SetupGate>
      </AuthGuard>
    ),
  },
];
