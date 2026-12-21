import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider as ThemeVarsProvider } from '@mui/material/styles';

import { useTranslate, useLocaleDirectionSync } from 'src/locales';

import { useSettingsContext } from 'src/components/settings';

import { useBranding } from './branding';
import { createTheme } from './create-theme';
import { Rtl } from './with-settings/right-to-left';

// ----------------------------------------------------------------------

export function ThemeProvider({ themeOverrides, children, ...other }) {
  const settings = useSettingsContext();
  const { currentLang } = useTranslate();
  // the layout's direction follows the language (Arabic: right to left), however it was chosen
  useLocaleDirectionSync();

  const branding = useBranding();

  // The business's brand colors win over personal settings.
  const theme = createTheme({
    settingsState: {
      ...settings.state,
      primaryColor: branding.primary ?? 'default',
      secondaryColor: branding.secondary ?? 'default',
    },
    localeComponents: currentLang?.systemValue,
    themeOverrides,
  });

  return (
    <ThemeVarsProvider disableTransitionOnChange theme={theme} {...other}>
      <CssBaseline />
      <Rtl direction={settings.state.direction}>{children}</Rtl>
    </ThemeVarsProvider>
  );
}
