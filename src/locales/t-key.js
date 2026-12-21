import i18next from 'i18next';

// ----------------------------------------------------------------------

/**
 * Marks a string kept in a table (a label map, a status list) as a translation key: it is
 * translated where it's shown, with t(value). Does nothing at run time; the translations test
 * reads tKey('…') like t('…').
 */
export function tKey(key) {
  return key;
}

/** Fills {{placeholders}}: the English text when no translation is loaded. */
function plain(key, vars = {}) {
  return String(key).replace(/{{\s*(\w+)\s*}}/g, (_m, name) => String(vars[name] ?? ''));
}

/**
 * A `t` for code outside React (helpers, label functions), in the current language:
 *   // i18n-namespace: common
 *   const t = fixedT('common');
 *   … t('Cannot reach the server.') …
 * Import it from 'src/locales/t-key' in pure modules (the 'src/locales' index starts i18next).
 * Where i18next isn't running (unit tests) it returns the English text.
 */
export function fixedT(namespace) {
  return (key, vars) =>
    i18next.isInitialized ? i18next.t(key, { ns: namespace, ...vars }) : plain(key, vars);
}
