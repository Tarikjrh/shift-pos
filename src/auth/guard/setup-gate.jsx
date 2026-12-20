import { Navigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';

import { paths } from 'src/routes/paths';

import { setupKeys, fetchSetupStatus } from 'src/api';

import { SplashScreen } from 'src/components/loading-screen';

import { usePermissions } from '../hooks';

// ----------------------------------------------------------------------

/**
 * Inside the app: a signed-in user who isn't staff yet is sent to first-run
 * setup when the business has no Admin. Staff pass straight through.
 */
export function SetupGate({ children }) {
  const { isStaff } = usePermissions();

  const { data, isPending } = useQuery({
    queryKey: setupKeys.status,
    queryFn: fetchSetupStatus,
    enabled: !isStaff,
  });

  if (isStaff) return <>{children}</>;

  if (isPending) return <SplashScreen />;

  if (data?.needsSetup) return <Navigate to={paths.setup} replace />;

  return <>{children}</>;
}
