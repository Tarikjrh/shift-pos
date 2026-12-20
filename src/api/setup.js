import { rpc } from './client';

// ----------------------------------------------------------------------

export const setupKeys = {
  status: ['setup', 'status'],
};

/** { needsSetup } — true until the first Admin exists. Works before sign-in. */
export async function fetchSetupStatus() {
  return rpc('setup_status');
}

/** First-run setup: the signed-in user becomes Admin; creates the first store. */
export async function completeFirstRunSetup({
  firstName,
  lastName,
  businessName,
  locationName,
  locationCode,
}) {
  return rpc('complete_first_run_setup', {
    p_first_name: firstName,
    p_last_name: lastName,
    p_business_name: businessName,
    p_location_name: locationName,
    p_location_code: locationCode,
  });
}
