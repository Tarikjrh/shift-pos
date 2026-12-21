import i18next from 'i18next';

import { receiptLanguage } from './receipt-html';

// ----------------------------------------------------------------------

/**
 * `t` and `lang` for receipt-html.js in a given language (the 'receipt' namespace, loaded on
 * demand): `await receiptTranslator(receiptLanguage(receipt))` for receipts (the client's or the
 * business's language), `receiptTranslator(i18next.language)` for staff papers (X / Z report).
 */
export async function receiptTranslator(lang) {
  const language = ['en', 'ar', 'fr'].includes(lang) ? lang : 'en';
  try {
    await i18next.loadNamespaces('receipt');
    await i18next.loadLanguages(language);
    return { t: i18next.getFixedT(language, 'receipt'), lang: language };
  } catch {
    return { lang: 'en' }; // translations unavailable: English
  }
}

/** The translator for a sale receipt's own language. */
export function translatorForReceipt(receipt) {
  return receiptTranslator(receiptLanguage(receipt));
}
