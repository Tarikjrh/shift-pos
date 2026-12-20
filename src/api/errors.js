// ----------------------------------------------------------------------

/**
 * Normalized error for everything coming back from Supabase.
 * `code` is the Postgres/PostgREST error code when there is one.
 */
export class ApiError extends Error {
  constructor({ message, code = null, details = null, hint = null, status = null, cause } = {}) {
    super(message || 'Something went wrong');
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

// TODO(phase-1): translate these through i18n (en/ar/fr).
const MESSAGES_BY_CODE = {
  42501: "You don't have permission to do this.",
  23505: 'This already exists.',
  23503: 'This is linked to other records.',
  PGRST116: 'Record not found.',
};

const UNIQUE_MESSAGES = {
  categories_name_unique: 'There is already a category with this name here.',
  brands_name_unique: 'There is already a brand with this name.',
  tax_classes_name_unique: 'There is already a tax class with this name.',
  product_variants_sku_unique: 'This SKU is already used by another item.',
  variant_barcodes_unique: 'This barcode is already used by another item.',
  product_options_name_unique: 'Two options have the same name.',
  product_option_values_unique: 'An option has the same value twice.',
  product_variants_combo_unique: 'Two variants have the same options.',
};

/** A short, user-facing message for toasts and form errors. */
export function getErrorMessage(error) {
  const apiError = toApiError(error);

  if (apiError.cause instanceof TypeError || /failed to fetch|network/i.test(apiError.message)) {
    return 'Cannot reach the server. Check your internet connection.';
  }

  // Our own database exceptions carry a readable message.
  if (apiError.code === '42501' && apiError.message?.startsWith('Missing permission')) {
    return apiError.message;
  }
  if (['55000', 'P0001', '22023'].includes(apiError.code)) {
    return apiError.message;
  }
  // Unique violations: our functions raise a readable message; the raw index error names a constraint.
  if (apiError.code === '23505') {
    const constraint = apiError.message?.match(/unique constraint "([^"]+)"/)?.[1];
    if (!constraint) return apiError.message;
    return UNIQUE_MESSAGES[constraint] ?? MESSAGES_BY_CODE[23505];
  }

  return MESSAGES_BY_CODE[apiError.code] ?? apiError.message;
}

/** 4xx-style errors that won't succeed on retry. */
export function isPermanentError(error) {
  const { code, status } = toApiError(error);

  if (status && status >= 400 && status < 500) return true;

  return Boolean(code && /^(22|23|42|55|P0|PGRST)/.test(String(code)));
}
