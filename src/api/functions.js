import { supabase } from './client';
import { ApiError } from './errors';

// ----------------------------------------------------------------------

/** Calls an Edge Function and surfaces its { message } on errors. */
export async function invokeFunction(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });

  if (error) {
    let message = error.message;
    let status = null;
    try {
      status = error.context?.status ?? null;
      const payload = await error.context?.json();
      message = payload?.message ?? message;
    } catch {
      // not JSON: keep the generic message
    }
    if (
      /Failed to send a request|FunctionsFetchError/i.test(message) ||
      error.name === 'FunctionsFetchError'
    ) {
      message = `The ${name} service is not reachable. Is the Edge Function deployed?`;
    }
    throw new ApiError({ message, status, code: status ? `HTTP${status}` : null, cause: error });
  }

  return data;
}
