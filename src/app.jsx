import 'src/global.css';

import { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';

import { usePathname, useTrackPreviousLocation } from 'src/routes/hooks';

import { queryClient } from 'src/lib/query-client';
import { LocalizationProvider } from 'src/locales';
import { BrandingProvider } from 'src/theme/branding';
import { themeConfig, ThemeProvider } from 'src/theme';
import { I18nProvider } from 'src/locales/i18n-provider';
import { LanguageDefaults } from 'src/locales/language-defaults';
import { TenantMissingView, isTenantConfigured } from 'src/tenant';

import { Snackbar } from 'src/components/snackbar';
import { ProgressBar } from 'src/components/progress-bar';
import { MotionLazy } from 'src/components/animate/motion-lazy';
import { SettingsDrawer, defaultSettings, SettingsProvider } from 'src/components/settings';

import { AuthProvider } from 'src/auth/context/supabase';

// ----------------------------------------------------------------------

const tenantConfigured = isTenantConfigured();

export default function App({ children }) {
  useScrollToTop();
  useTrackPreviousLocation();

  return (
    <I18nProvider>
      <SettingsProvider defaultSettings={defaultSettings}>
        <LocalizationProvider>
          <BrandingProvider>
            <ThemeProvider
              modeStorageKey={themeConfig.modeStorageKey}
              defaultMode={themeConfig.defaultMode}
            >
              <MotionLazy>
                <Snackbar />
                <ProgressBar />
                <SettingsDrawer defaultSettings={defaultSettings} />

                {tenantConfigured ? (
                  <QueryClientProvider client={queryClient}>
                    <AuthProvider>
                      <LanguageDefaults />
                      {children}
                    </AuthProvider>
                  </QueryClientProvider>
                ) : (
                  <TenantMissingView />
                )}
              </MotionLazy>
            </ThemeProvider>
          </BrandingProvider>
        </LocalizationProvider>
      </SettingsProvider>
    </I18nProvider>
  );
}

// ----------------------------------------------------------------------

function useScrollToTop() {
  const pathname = usePathname();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return null;
}
