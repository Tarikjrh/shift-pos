import { lazy, Suspense } from 'react';

import { SplashScreen } from 'src/components/loading-screen';

// ----------------------------------------------------------------------

const TillPage = lazy(() => import('src/pages/till'));

/** The till sign-in screen. Public: the device token, not a login, opens it. */
export const tillRoutes = [
  {
    path: 'till',
    element: (
      <Suspense fallback={<SplashScreen />}>
        <TillPage />
      </Suspense>
    ),
  },
];
