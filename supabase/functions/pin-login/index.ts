// pin-login: a staff member signs in at a registered till with their PIN.
//
// POST { deviceToken, staffId, pin } -> { access_token, refresh_token }
//
// 1. verify_staff_pin() (service role) checks the device, the person's access to
//    the till's location, the PIN, and lockouts (5 wrong PINs = 5 minutes).
// 2. We mint a one-time login link for that person and exchange it right away,
//    so the till gets a normal Supabase session: RLS and the audit log see the
//    real person, never a shared "till" account.
import { anonClient, adminClient } from '../_shared/clients.ts';
import { fail, json, readJson, corsHeaders } from '../_shared/http.ts';

type Body = { deviceToken?: string; staffId?: string; pin?: string };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return fail('Method not allowed', 405);

  const body = await readJson<Body>(req);
  if (!body?.deviceToken || !body?.staffId || !/^\d{4,6}$/.test(body?.pin ?? '')) {
    return fail('Pick your name and enter your 4-6 digit PIN.');
  }

  const admin = adminClient();

  const { data: check, error: checkError } = await admin.rpc('verify_staff_pin', {
    p_token: body.deviceToken,
    p_staff_id: body.staffId,
    p_pin: body.pin,
  });
  if (checkError) return fail(checkError.message, 403);
  if (!check?.ok) return fail(check?.message ?? 'Wrong PIN.', 401);

  const { data: userData, error: userError } = await admin.auth.admin.getUserById(check.userId);
  if (userError || !userData?.user?.email) return fail('This login is not set up correctly.', 500);

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: userData.user.email,
  });
  if (linkError || !link?.properties?.hashed_token) return fail('Could not sign you in. Try again.', 500);

  const { data: session, error: otpError } = await anonClient().auth.verifyOtp({
    type: 'magiclink',
    token_hash: link.properties.hashed_token,
  });
  if (otpError || !session?.session) return fail('Could not sign you in. Try again.', 500);

  return json({
    access_token: session.session.access_token,
    refresh_token: session.session.refresh_token,
  });
});
