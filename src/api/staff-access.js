import { paths } from 'src/routes/paths';

import { rpc, supabase } from './client';
import { invokeFunction } from './functions';

// ----------------------------------------------------------------------

export const registerKeys = {
  all: ['registers'],
  list: ['registers', 'list'],
  till: (token) => ['registers', 'till', token],
  approvers: (token, permission) => ['registers', 'approvers', token, permission],
};

/**
 * Gives a staff member a login.
 * mode 'invite': emails them a link to set a password. 'pin': PIN-only login for tills.
 */
export async function createStaffLogin({ staffId, mode }) {
  return invokeFunction('staff-login', {
    staffId,
    mode,
    redirectTo: `${window.location.origin}${paths.auth.updatePassword}`,
  });
}

/** PIN sign-in at a registered till. Replaces the current session with the staff member's. */
export async function pinLogin({ deviceToken, staffId, pin }) {
  const tokens = await invokeFunction('pin-login', { deviceToken, staffId, pin });
  const { error } = await supabase.auth.setSession(tokens);
  if (error) throw error;
  return true;
}

// Tills -----------------------------------------------------------------

export async function fetchRegisters() {
  return rpc('list_registers');
}

/** Registers this device as a till. Returns { registerId, token } (token shown once). */
export async function registerDevice({ locationId, name }) {
  return rpc('register_device', { p_location_id: locationId, p_name: name });
}

/** Till screen before sign-in: location, business and the staff who can sign in here. */
export async function fetchTillInfo(token) {
  return rpc('till_info', { p_token: token });
}

export async function updateRegister({ id, ...patch }) {
  const { error } = await supabase.from('registers').update(patch).eq('id', id);
  if (error) throw error;
}

/** Who at this till's store can approve `permission` (has it and a PIN): [{ id, name, color, role }]. */
export async function fetchApprovalStaff({ deviceToken, permission }) {
  return rpc('approval_staff', { p_token: deviceToken, p_permission: permission });
}

/**
 * Manager PIN approval by the person picked in the dialog:
 * returns { ok, approvalId, approverName } or { ok: false, message }.
 */
export async function approveWithPin({ deviceToken, staffId, pin, permission }) {
  return rpc('approve_with_pin', {
    p_token: deviceToken,
    p_staff_id: staffId,
    p_pin: pin,
    p_permission: permission,
  });
}
