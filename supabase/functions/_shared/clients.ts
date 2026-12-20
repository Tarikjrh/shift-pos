import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

// Supabase provides these to every deployed function.
const url = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

/** Service role: bypasses RLS. Use only after checking who is asking. */
export function adminClient(): SupabaseClient {
  return createClient(url, serviceKey, noSession);
}

/** Acts as the caller (their JWT), so RLS and permission checks apply to them. */
export function callerClient(req: Request): SupabaseClient {
  return createClient(url, anonKey, {
    ...noSession,
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
}

/** Anonymous client (used to exchange a one-time login link for a session). */
export function anonClient(): SupabaseClient {
  return createClient(url, anonKey, noSession);
}
