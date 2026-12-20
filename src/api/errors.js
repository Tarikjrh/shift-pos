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
  if (apiError.code === '55000' || apiError.code === 'P0001') {
    return apiError.message;
  }

  return MESSAGES_BY_CODE[apiError.code] ?? apiError.message;
}

/** 4xx-style errors that won't succeed on retry. */
export function isPermanentError(error) {
  const { code, status } = toApiError(error);

  if (status && status >= 400 && status < 500) return true;

  return Boolean(code && /^(22|23|42|55|P0|PGRST)/.test(String(code)));
}
