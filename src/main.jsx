import * as z from 'zod';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Outlet, RouterProvider, createBrowserRouter } from 'react-router';

import App from './app';
import { routesSection } from './routes/sections';
import { ErrorBoundary } from './routes/components';
import { initMonitoring, rootErrorHandlers } from './monitoring';

// ----------------------------------------------------------------------

// The Content-Security-Policy forbids eval: tell Zod not to probe for `new Function` (its
// compiled parsers), which would only be refused and reported as a violation.
z.config({ jitless: true });

// errors to Sentry (if this build has a DSN) and to the tenant's app_errors log (src/monitoring)
initMonitoring();

const router = createBrowserRouter([
  {
    Component: () => (
      <App>
        <Outlet />
      </App>
    ),
    errorElement: <ErrorBoundary />,
    children: routesSection,
  },
]);

const root = createRoot(document.getElementById('root'), rootErrorHandlers);

root.render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
