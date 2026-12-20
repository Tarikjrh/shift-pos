import { useMemo, useState, useEffect, useCallback, createContext } from 'react';

import { supabase } from 'src/lib/supabase';
import { isTenantConfigured } from 'src/tenant';

import { isHexColor } from './generate-palette';

// ----------------------------------------------------------------------

/**
 * The business's branding (name, logo, colors), loaded before sign-in through
 * the public `get_public_branding()` function and cached so the next start
 * paints in the right colors immediately.
 *
 * TODO(phase-1): the Branding settings page calls refresh() after saving.
 */

const CACHE_KEY = 'shiftpos.branding';

export const BrandingContext = createContext(null);

function readCache() {
  try {
    return JSON.parse(window.localStorage.getItem(CACHE_KEY)) ?? null;
  } catch {
    return null;
  }
}

function normalize(raw) {
  const branding = raw?.branding ?? {};

  return {
    name: raw?.name ?? null,
    logoPath: raw?.logoPath ?? null,
    defaultLanguage: raw?.defaultLanguage ?? null,
    primary: isHexColor(branding.primary) ? branding.primary : null,
    secondary: isHexColor(branding.secondary) ? branding.secondary : null,
  };
}

export function BrandingProvider({ children }) {
  const [state, setState] = useState(() => normalize(readCache()));

  const refresh = useCallback(async () => {
    if (!isTenantConfigured()) return;

    const { data, error } = await supabase.rpc('get_public_branding');

    if (error) {
      console.warn('[branding] could not load branding:', error.message);
      return;
    }

    window.localStorage.setItem(CACHE_KEY, JSON.stringify(data ?? {}));
    setState(normalize(data));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo(() => ({ ...state, refresh }), [state, refresh]);

  return <BrandingContext value={value}>{children}</BrandingContext>;
}
