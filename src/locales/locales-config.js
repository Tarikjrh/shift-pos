import i18next from 'i18next';
import resourcesToBackend from 'i18next-resources-to-backend';

// MUI Core Locales
import { frFR as frFRCore, arSA as arSACore } from '@mui/material/locale';
// MUI Date Pickers Locales
import { enUS as enUSDate, frFR as frFRDate } from '@mui/x-date-pickers/locales';
// MUI Data Grid Locales
import {
  enUS as enUSDataGrid,
  frFR as frFRDataGrid,
  arSD as arSDDataGrid,
} from '@mui/x-data-grid/locales';

import { arPickers } from './pickers-arabic';

// ----------------------------------------------------------------------

// Supported languages
export const supportedLngs = ['en', 'ar', 'fr'];

// Fallback and default namespace
export const fallbackLng = 'en';
export const defaultNS = 'common';

/**
 * Every namespace (one JSON per language in langs/<lang>/), loaded when the app starts (only the
 * current language and English): helpers outside React (fixedT) and shared filters can then
 * translate on any screen. A test keeps this list equal to the files.
 */
export const namespaces = [
  'common',
  'messages',
  'nav',
  'auth',
  'till',
  'receipt',
  'sales',
  'clients',
  'catalog',
  'inventory',
  'purchasing',
  'staff',
  'reports',
  'settings',
  'expenses',
];

// Storage config
export const storageConfig = {
  cookie: { key: 'i18next', autoDetection: false },
  localStorage: { key: 'i18nextLng', autoDetection: false },
};

// ----------------------------------------------------------------------

/**
 * @countryCode https://flagcdn.com/en/codes.json
 * @adapterLocale https://github.com/iamkun/dayjs/tree/master/src/locale
 * @numberFormat https://simplelocalize.io/data/locales/
 */

export const allLangs = [
  {
    value: 'en',
    label: 'English',
    countryCode: 'US',
    adapterLocale: 'en',
    numberFormat: { code: 'en-US', currency: 'USD' },
    systemValue: {
      components: { ...enUSDate.components, ...enUSDataGrid.components },
    },
  },
  {
    value: 'fr',
    label: 'Français',
    countryCode: 'FR',
    adapterLocale: 'fr',
    numberFormat: { code: 'fr-FR', currency: 'USD' },
    systemValue: {
      components: { ...frFRCore.components, ...frFRDate.components, ...frFRDataGrid.components },
    },
  },
  {
    value: 'ar',
    label: 'العربية',
    countryCode: 'LB',
    adapterLocale: 'ar-iq', // Levantine month names, Western digits
    numberFormat: { code: 'ar-LB-u-nu-latn', currency: 'USD' },
    systemValue: {
      components: {
        ...arSACore.components,
        ...arPickers.components,
        ...arSDDataGrid.components,
      },
    },
  },
];

// ----------------------------------------------------------------------

export const i18nResourceLoader = resourcesToBackend(
  (lang, namespace) => import(`./langs/${lang}/${namespace}.json`)
);

/**
 * Translations (PLAN.md Phase 10): the English text is the key, e.g. t('Pay') with
 * { "Pay": "ادفع" } in langs/ar/till.json, so a missing translation shows the English text.
 * One namespace per area of the app (common, till, receipt…); plurals use i18next's
 * suffixes (`_one`, `_other`; Arabic also `_zero`, `_two`, `_few`, `_many`).
 * `src/locales/translations.test.js` checks every t('…') in the code has its ar / fr entries.
 */
export function i18nOptions(lang = fallbackLng, namespace = namespaces) {
  return {
    // debug: true,
    supportedLngs,
    fallbackLng,
    lng: lang,
    /********/
    fallbackNS: defaultNS,
    defaultNS,
    ns: namespace,
    // keys are English sentences: '.' and ':' are text, not separators
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
    returnEmptyString: false,
  };
}

export function getCurrentLang(lang) {
  const fallbackLang = allLangs.find((l) => l.value === fallbackLng) ?? allLangs[0];

  if (!lang) {
    return fallbackLang;
  }

  return allLangs.find((l) => l.value === lang) ?? fallbackLang;
}

/**
 * The data grid's texts in the current language ("Rows per page", "1–25 of 80"…). A grid given its
 * own `localeText` prop loses the theme's (the prop replaces it), so spread these first:
 *   localeText={{ ...gridLocaleText(), noRowsLabel: t('No sales yet') }}
 */
export function gridLocaleText(lang = i18next.resolvedLanguage) {
  return getCurrentLang(lang).systemValue?.components?.MuiDataGrid?.defaultProps?.localeText ?? {};
}
