import { use } from 'react';

import { BrandingContext } from './branding-provider';

// ----------------------------------------------------------------------

export function useBranding() {
  const context = use(BrandingContext);

  if (!context) throw new Error('useBranding must be used inside BrandingProvider');

  return context;
}
