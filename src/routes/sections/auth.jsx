// i18n-namespace: auth
import { Outlet } from 'react-router';
import { lazy, Suspense } from 'react';

import { tKey } from 'src/locales';
import { AuthSplitLayout } from 'src/layouts/auth-split';

import { SplashScreen } from 'src/components/loading-screen';

import { GuestGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

/**
 * TODO(phase-1): replace with the POS sign-in flow (see docs/PLAN.md, "Authentication").
 */
const Auth = {
  SignInPage: lazy(() => import('src/pages/auth/sign-in')),
  SignUpPage: lazy(() => import('src/pages/auth/sign-up')),
  VerifyPage: lazy(() => import('src/pages/auth/verify')),
  UpdatePasswordPage: lazy(() => import('src/pages/auth/update-password')),
  ResetPasswordPage: lazy(() => import('src/pages/auth/reset-password')),
};

export const authRoutes = [
  {
    path: 'auth',
    element: (
      <Suspense fallback={<SplashScreen />}>
        <Outlet />
      </Suspense>
    ),
    children: [
      {
        path: 'sign-in',
        element: (
          <GuestGuard>
            <AuthSplitLayout slotProps={{ section: { title: tKey('Hi, welcome back') } }}>
              <Auth.SignInPage />
            </AuthSplitLayout>
          </GuestGuard>
        ),
      },
      {
        path: 'sign-up',
        element: (
          <GuestGuard>
            <AuthSplitLayout>
              <Auth.SignUpPage />
            </AuthSplitLayout>
          </GuestGuard>
        ),
      },
      {
        path: 'verify',
        element: (
          <AuthSplitLayout>
            <Auth.VerifyPage />
          </AuthSplitLayout>
        ),
      },
      {
        path: 'reset-password',
        element: (
          <AuthSplitLayout>
            <Auth.ResetPasswordPage />
          </AuthSplitLayout>
        ),
      },
      {
        path: 'update-password',
        element: (
          <AuthSplitLayout>
            <Auth.UpdatePasswordPage />
          </AuthSplitLayout>
        ),
      },
    ],
  },
];
