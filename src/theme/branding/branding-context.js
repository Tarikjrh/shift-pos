import { createContext } from 'react';

// ----------------------------------------------------------------------

// Kept in its own module so hot-reloading the provider doesn't recreate the context.
export const BrandingContext = createContext(null);
