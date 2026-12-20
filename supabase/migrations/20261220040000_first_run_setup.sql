-- =============================================================================
-- Shift POS: first-run setup
--
-- A new tenant database has no staff, so nobody could ever get permissions.
-- The first person who signs up completes setup and becomes the Admin. Once an
-- active Admin with a login exists, setup can never run again.
--
-- After setup, turn OFF "Allow new users to sign up" in the project's Auth
-- settings; staff are invited instead.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- System actions
--
-- Trusted SECURITY DEFINER functions sometimes need to do what no user may do
-- (e.g. create the first Admin). They call private.begin_system_action(), which
-- makes private.is_privileged() true until private.end_system_action() or the
-- end of the transaction. App users can't set this: they can't run SQL, and the
-- check also requires running as the function owner, not as anon/authenticated.
-- -----------------------------------------------------------------------------

create or replace function private.is_privileged()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or (auth.jwt() is null and session_user <> 'authenticator')
      or (coalesce(current_setting('shiftpos.system_action', true), '') = 'on'
          and current_user not in ('anon', 'authenticated'));
$$;

create or replace function private.begin_system_action()
returns void
language sql
set search_path = ''
as $$
  select set_config('shiftpos.system_action', 'on', true);
$$;

create or replace function private.end_system_action()
returns void
language sql
set search_path = ''
as $$
  select set_config('shiftpos.system_action', 'off', true);
$$;

revoke all on function private.begin_system_action(), private.end_system_action() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Setup status (readable before sign-in: decides whether to offer sign-up)
-- -----------------------------------------------------------------------------

create or replace function private.has_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.staff s
      join public.roles r on r.id = s.role_id
     where r.key = 'admin'
       and s.user_id is not null
       and s.status = 'active'
       and s.deleted_at is null
  );
$$;

create or replace function public.setup_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('needsSetup', not private.has_admin());
$$;

revoke all on function public.setup_status() from public;
grant execute on function public.setup_status() to anon, authenticated;

-- -----------------------------------------------------------------------------
-- complete_first_run_setup
-- -----------------------------------------------------------------------------

create or replace function public.complete_first_run_setup(
  p_first_name text,
  p_last_name text,
  p_business_name text,
  p_location_name text,
  p_location_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_location_id uuid;
  v_staff_id uuid;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Sign in first.';
  end if;

  -- one setup at a time, ever
  perform pg_advisory_xact_lock(hashtext('shiftpos.first_run_setup'));

  if private.has_admin() then
    raise exception using errcode = '55000', message = 'This business is already set up.';
  end if;

  if coalesce(trim(p_first_name), '') = '' or coalesce(trim(p_business_name), '') = ''
     or coalesce(trim(p_location_name), '') = '' then
    raise exception using errcode = '22023', message = 'Your name, the business name and a location name are required.';
  end if;

  select email into v_email from auth.users where id = v_uid;

  perform private.begin_system_action();

  update public.business
     set name = trim(p_business_name);

  insert into public.locations (name, code, type)
  values (trim(p_location_name), upper(trim(p_location_code)), 'store')
  returning id into v_location_id;

  -- A leftover (non-admin) staff row for this login is upgraded instead of duplicated.
  select id into v_staff_id from public.staff where user_id = v_uid and deleted_at is null;

  if v_staff_id is null then
    insert into public.staff (user_id, first_name, last_name, email, role_id, all_locations, default_location_id)
    values (
      v_uid, trim(p_first_name), coalesce(trim(p_last_name), ''), v_email,
      (select id from public.roles where key = 'admin'), true, v_location_id
    )
    returning id into v_staff_id;
  else
    update public.staff
       set first_name = trim(p_first_name),
           last_name = coalesce(trim(p_last_name), ''),
           role_id = (select id from public.roles where key = 'admin'),
           status = 'active',
           all_locations = true,
           default_location_id = v_location_id
     where id = v_staff_id;
  end if;

  perform private.end_system_action();

  return jsonb_build_object('staffId', v_staff_id, 'locationId', v_location_id);
end;
$$;

revoke all on function public.complete_first_run_setup(text, text, text, text, text) from public, anon;
grant execute on function public.complete_first_run_setup(text, text, text, text, text) to authenticated;
