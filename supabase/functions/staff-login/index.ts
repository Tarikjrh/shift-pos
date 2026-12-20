// staff-login: give a staff member a login.
//
// POST { staffId, mode } with the caller's JWT (needs staff.manage).
//   mode "invite": emails them an invite to set a password (needs staff.email).
//   mode "pin":    a login used only for PIN sign-in at tills (no email needed).
// Then links the login to the staff record.
import { adminClient, callerClient } from '../_shared/clients.ts';
import { fail, json, readJson, corsHeaders } from '../_shared/http.ts';

type Body = { staffId?: string; mode?: 'invite' | 'pin'; redirectTo?: string };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return fail('Method not allowed', 405);

  const body = await readJson<Body>(req);
  if (!body?.staffId || !['invite', 'pin'].includes(body?.mode ?? '')) {
    return fail('staffId and mode ("invite" or "pin") are required.');
  }

  // Who is asking, and may they?
  const caller = callerClient(req);
  const { data: allowed, error: canError } = await caller.rpc('can', { p_permission: 'staff.manage' });
  if (canError) return fail('Sign in first.', 401);
  if (!allowed) return fail('Missing permission: staff.manage', 403);

  // Read the staff row as the caller, so they only reach staff they can see.
  const { data: staff, error: staffError } = await caller
    .from('staff')
    .select('id, user_id, email, display_name, deleted_at')
    .eq('id', body.staffId)
    .maybeSingle();
  if (staffError || !staff || staff.deleted_at) return fail('Staff member not found.', 404);
  if (staff.user_id) return fail(`${staff.display_name} already has a login.`, 409);

  const admin = adminClient();
  let userId: string | undefined;

  if (body.mode === 'invite') {
    if (!staff.email) return fail('Add an email address first, or create a PIN-only login.');
    const { data, error } = await admin.auth.admin.inviteUserByEmail(staff.email, {
      data: { display_name: staff.display_name },
      redirectTo: body.redirectTo,
    });
    if (error) {
      return fail(
        /already been registered|already exists/i.test(error.message)
          ? 'Someone already has a login with that email.'
          : error.message,
        409
      );
    }
    userId = data.user?.id;
  } else {
    // Never emailed: the address only has to be unique and well-formed.
    const { data, error } = await admin.auth.admin.createUser({
      email: `pin-${staff.id}@staff.shiftpos.invalid`,
      email_confirm: true,
      user_metadata: { display_name: staff.display_name, pin_only: true },
    });
    if (error) return fail(error.message, 409);
    userId = data.user?.id;
  }

  if (!userId) return fail('Could not create the login.', 500);

  const { error: linkError } = await admin
    .from('staff')
    .update({ user_id: userId })
    .eq('id', staff.id)
    .is('user_id', null);
  if (linkError) return fail(linkError.message, 500);

  return json({ userId, mode: body.mode });
});
