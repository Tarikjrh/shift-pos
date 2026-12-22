// i18n-namespace: common
import { tKey, fixedT } from 'src/locales/t-key';
import { dbMessage, translateDbMessage } from 'src/locales/db-message';

// Our own messages are translated here; the database's readable messages through db-message.js.
const t = fixedT('common');

// ----------------------------------------------------------------------

/**
 * Normalized error for everything coming back from Supabase.
 * `code` is the Postgres/PostgREST error code when there is one.
 */
export class ApiError extends Error {
  constructor({ message, code = null, details = null, hint = null, status = null, cause } = {}) {
    super(message || t('Something went wrong.'));
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
    this.hint = hint;
    this.status = status;
    this.cause = cause;
  }
}

export function toApiError(error) {
  if (error instanceof ApiError) return error;

  return new ApiError({
    message: error?.message,
    code: error?.code ?? null,
    details: error?.details ?? null,
    hint: error?.hint ?? null,
    status: error?.status ?? null,
    cause: error,
  });
}

const MESSAGES_BY_CODE = {
  42501: tKey('You don’t have permission to do this.'),
  23505: tKey('This already exists.'),
  23503: tKey('This is linked to other records.'),
  PGRST116: tKey('Record not found.'),
};

const UNIQUE_MESSAGES = {
  categories_name_unique: tKey('There is already a category with this name here.'),
  brands_name_unique: tKey('There is already a brand with this name.'),
  tax_classes_name_unique: tKey('There is already a tax class with this name.'),
  product_variants_sku_unique: tKey('This SKU is already used by another item.'),
  variant_barcodes_unique: tKey('This barcode is already used by another item.'),
  product_options_name_unique: tKey('Two options have the same name.'),
  product_option_values_unique: tKey('An option has the same value twice.'),
  product_variants_combo_unique: tKey('Two variants have the same options.'),
};

/** A short, user-facing message for toasts and form errors. */
export function getErrorMessage(error) {
  const apiError = toApiError(error);

  if (apiError.cause instanceof TypeError || /failed to fetch|network/i.test(apiError.message)) {
    return t('Cannot reach the server. Check your internet connection.');
  }

  // Our own database exceptions carry a readable message.
  if (apiError.code === '42501' && apiError.message?.startsWith('Missing permission')) {
    return translateDbMessage(apiError.message);
  }
  if (['55000', 'P0001', '22023'].includes(apiError.code)) {
    return translateDbMessage(apiError.message);
  }
  // Unique violations: our functions raise a readable message; the raw index error names a constraint.
  if (apiError.code === '23505') {
    const constraint = apiError.message?.match(/unique constraint "([^"]+)"/)?.[1];
    if (!constraint) return translateDbMessage(apiError.message);
    return t(UNIQUE_MESSAGES[constraint] ?? MESSAGES_BY_CODE[23505]);
  }

  // our own refusals (42501 "You don't work at that location.") are readable: prefer them
  const ours = dbMessage(apiError.message);
  if (ours) return ours;
  return MESSAGES_BY_CODE[apiError.code] ? t(MESSAGES_BY_CODE[apiError.code]) : apiError.message;
}

/** 4xx-style errors that won't succeed on retry. */
export function isPermanentError(error) {
  const { code, status } = toApiError(error);

  if (status && status >= 400 && status < 500) return true;

  return Boolean(code && /^(22|23|42|55|P0|PGRST)/.test(String(code)));
}
