-- =============================================================================
-- public.can(permission): does the caller have this permission?
-- Lets Edge Functions check the signed-in user's permissions with the same
-- rules RLS uses. Only answers about the caller themselves.
-- =============================================================================

create or replace function public.can(p_permission text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select auth.uid() is not null and private.has_permission(p_permission);
$$;

revoke all on function public.can(text) from public, anon;
grant execute on function public.can(text) to authenticated;
