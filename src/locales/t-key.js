// ----------------------------------------------------------------------

/**
 * Marks a string kept in a table (a label map, a status list) as a translation key: it is
 * translated where it's shown, with t(value). Does nothing at run time; the translations test
 * reads tKey('…') like t('…').
 */
export function tKey(key) {
  return key;
}
