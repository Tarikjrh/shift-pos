-- =============================================================================
-- Fix: complete_first_run_setup failed through the API with
-- "UPDATE requires a WHERE clause".
--
-- Supabase loads the `safeupdate` extension for API requests, which rejects
-- UPDATE/DELETE without WHERE. Direct connections (migrations, tests) don't load
-- it, so tests passed. Database tests now `load 'safeupdate'` to match the API.
-- Rule: always give UPDATE a WHERE, even on single-row tables (`where singleton`).
-- =============================================================================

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
     set name = trim(p_business_name)
   where singleton;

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

