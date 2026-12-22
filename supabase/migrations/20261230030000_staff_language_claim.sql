-- Phase 10: each person's language at sign-in.
-- staff.language (Staff > Language) was stored but never used. The access token now carries it as
-- app_language; the app switches to it once at each sign-in (src/locales/language-defaults.jsx).
-- Same function as in 20261220090000_sign_in_log, plus that claim.

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_claims jsonb := coalesce(event -> 'claims', '{}'::jsonb);
  v_method text := event ->> 'authentication_method';
  v_staff record;
begin
  select s.id, s.all_locations, s.location_ids, s.language, r.key as role_key, r.permissions
    into v_staff
    from public.staff s
    join public.roles r on r.id = s.role_id and r.deleted_at is null
   where s.user_id = (event ->> 'user_id')::uuid
     and s.deleted_at is null
     and s.status = 'active';

  if not found then
    v_claims := v_claims
      || jsonb_build_object('app_role', null, 'app_permissions', '[]'::jsonb,
                            'staff_id', null, 'location_ids', '[]'::jsonb, 'app_language', null);
  else
    v_claims := v_claims || jsonb_build_object(
      'app_role', v_staff.role_key,
      'app_permissions', to_jsonb(v_staff.permissions),
      'staff_id', v_staff.id,
      'app_language', v_staff.language,
      'location_ids', case
        when v_staff.all_locations or v_staff.permissions @> '{*}' then '["*"]'::jsonb
        else to_jsonb(v_staff.location_ids::text[])
      end
    );
  end if;

  if v_method in ('password', 'invite', 'recovery', 'email/signup', 'oauth', 'sso/saml') then
    begin
      insert into public.sign_ins (staff_id, user_id, method, outcome, detail)
      values (
        v_staff.id,
        (event ->> 'user_id')::uuid,
        case v_method
          when 'password' then 'password'
          when 'invite' then 'invite'
          when 'recovery' then 'recovery'
          else 'other'
        end,
        case when v_staff.id is null then 'not_allowed' else 'success' end,
        case when v_staff.id is null then 'Signed in, but not an active staff member' end
      );
    exception when others then
      null; -- never block a sign-in because logging failed
    end;
  end if;

  return jsonb_set(event, '{claims}', v_claims);
end;
$$;

grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
