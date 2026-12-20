-- =============================================================================
-- Fix: staff location checks
--
-- * The "location exists" check ran with the caller's RLS, so a manager who
--   can't see a location got "Unknown location" for a location that exists.
-- * New rule: non-admins can only give staff access to locations they can
--   access themselves (locations a person already had are left alone).
-- * Hygiene: functions created in `private` no longer get EXECUTE for PUBLIC
--   by default; grant what RLS/triggers need explicitly.
-- =============================================================================

alter default privileges in schema private revoke execute on functions from public;

-- First id in the list that isn't a live location. Ignores RLS on purpose.
create or replace function private.first_unknown_location(p_ids uuid[])
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l
    from unnest(p_ids) as l
   where not exists (select 1 from public.locations where id = l and deleted_at is null)
   limit 1;
$$;

revoke all on function private.first_unknown_location(uuid[]) from public;
grant execute on function private.first_unknown_location(uuid[]) to authenticated, service_role;

create or replace function private.tg_staff_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_role_permissions text[];
  v_bad_location uuid;
begin
  v_bad_location := private.first_unknown_location(new.location_ids);
  if v_bad_location is not null then
    raise exception using errcode = '23503', message = format('Unknown location %s', v_bad_location);
  end if;

  if private.is_privileged() or private.has_permission('*') then
    return new;
  end if;

  if tg_op = 'UPDATE' and new.user_id is not null and new.user_id = auth.uid()
     and (new.role_id is distinct from old.role_id
          or new.all_locations is distinct from old.all_locations
          or new.location_ids is distinct from old.location_ids
          or new.status is distinct from old.status) then
    raise exception using errcode = '42501', message = 'You cannot change your own role, locations or status.';
  end if;

  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception using errcode = '42501', message = 'Logins are linked by the invite process only.';
  end if;

  if tg_op = 'INSERT' or new.role_id is distinct from old.role_id then
    select permissions into v_role_permissions from public.roles where id = new.role_id;
    if exists (select 1 from unnest(v_role_permissions) as p where not private.has_permission(p)) then
      raise exception using errcode = '42501',
        message = 'You cannot give someone a role with permissions you do not have.';
    end if;
  end if;

  if new.all_locations and (tg_op = 'INSERT' or not old.all_locations) then
    raise exception using errcode = '42501', message = 'Only admins can give access to all locations.';
  end if;

  if exists (
       select 1 from unnest(new.location_ids) as l
        where not private.has_location_access(l)
          and (tg_op = 'INSERT' or not l = any (old.location_ids))
     ) then
    raise exception using errcode = '42501',
      message = 'You can only give access to locations you can access yourself.';
  end if;

  return new;
end;
$$;
