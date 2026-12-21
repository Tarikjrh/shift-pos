import { useSetState } from 'minimal-shared/hooks';
import { useMemo, useEffect, useCallback } from 'react';

import { supabase } from 'src/lib/supabase';
import { queryClient } from 'src/lib/query-client';
import { setMonitoringUser } from 'src/monitoring';

import { AuthContext } from '../auth-context';
import { claimsFromToken } from '../../permissions';

// ----------------------------------------------------------------------

/**
 * Role, permissions, staff id and locations come from the access token claims
 * (custom access token hook). They refresh with the token, so after changing
 * someone's role call supabase.auth.refreshSession() (or they re-login).
 */

export function AuthProvider({ children }) {
  const { state, setState } = useSetState({ user: null, loading: true });

  const applySession = useCallback(
    (session) => {
      setState({ user: session ? { ...session, ...session.user } : null, loading: false });
    },
    [setState]
  );

  const checkUserSession = useCallback(async () => {
    try {
      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();

      if (error) throw error;

      applySession(session);
    } catch (error) {
      console.error(error);
      applySession(null);
    }
  }, [applySession]);

  useEffect(() => {
    checkUserSession();

    // Keep state in sync with token refresh and sign-in/out in other tabs.
    // Do not call other supabase methods inside this callback (it can deadlock).
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // Never let one user's cached data show up for the next user on a shared till.
      if (event === 'SIGNED_OUT') queryClient.clear();
      applySession(session);
    });

    return () => data?.subscription?.unsubscribe();
  }, [checkUserSession, applySession]);

  // ----------------------------------------------------------------------

  // error reports carry who was signed in (staff id and role only)
  useEffect(() => {
    setMonitoringUser(state.user ? claimsFromToken(state.user.access_token) : null);
  }, [state.user]);

  const checkAuthenticated = state.user ? 'authenticated' : 'unauthenticated';

  const status = state.loading ? 'loading' : checkAuthenticated;

  const memoizedValue = useMemo(
    () => ({
      user: state.user
        ? {
            ...state.user,
            ...claimsFromToken(state.user.access_token),
            id: state.user?.id,
            accessToken: state.user?.access_token,
            displayName: state.user?.user_metadata?.display_name ?? state.user?.email,
          }
        : null,
      checkUserSession,
      loading: status === 'loading',
      authenticated: status === 'authenticated',
      unauthenticated: status === 'unauthenticated',
    }),
    [checkUserSession, state.user, status]
  );

  return <AuthContext value={memoizedValue}>{children}</AuthContext>;
}
