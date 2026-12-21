import { QueryCache, QueryClient, MutationCache } from '@tanstack/react-query';

import { captureError } from 'src/monitoring';
import { getErrorMessage, isPermanentError } from 'src/api/errors';

import { toast } from 'src/components/snackbar';

// ----------------------------------------------------------------------

/**
 * Error conventions:
 * - Mutations: a failed mutation shows a toast automatically, unless it has
 *   its own `onError` or `meta: { silent: true }`.
 * - Queries: a toast only when a background refetch fails (data is already on
 *   screen). First-load errors are rendered by the screen itself.
 */
export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      // bugs and server failures go to monitoring (expected answers don't: see shouldReport)
      captureError(error, { context: { query: String(query.queryKey?.[0] ?? '') } });
      if (query.meta?.silent) return;
      if (query.state.data !== undefined) toast.error(getErrorMessage(error));
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      captureError(error, {
        context: { mutation: String(mutation.options.mutationKey?.[0] ?? '') },
      });
      if (mutation.meta?.silent || mutation.options.onError) return;
      toast.error(getErrorMessage(error));
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => !isPermanentError(error) && failureCount < 2,
    },
    mutations: {
      retry: false,
    },
  },
});
