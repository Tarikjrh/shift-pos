import { useEffect } from 'react';
import { useLocation } from 'react-router';

// ----------------------------------------------------------------------

// The page the user was on before this one (path + query), so a back button
// can return to a list with its filters and page instead of a bare URL.
let current = null;
let previous = null;

export function useTrackPreviousLocation() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    const here = pathname + search;
    if (here !== current) {
      previous = current;
      current = here;
    }
  }, [pathname, search]);
}

export function getPreviousLocation() {
  return previous;
}
