-- =============================================================================
-- Shift POS: staff access — PINs, tills (registered devices), PIN login checks,
-- manager PIN approvals.
--
-- Flow at a till:
--   1. A manager registers the device to a location -> the device keeps a secret
--      token (only its SHA-256 hash is stored).
--   2. The till lists that location's staff with till_info(token) (no login needed).
--   3. Staff pick their name + enter their PIN -> the pin-login Edge Function calls
--      verify_staff_pin() with the service role and returns a real session.
--   4. Actions above a person's limits ask for a manager PIN: approve_with_pin()
--      returns a short-lived, single-use approval id that the action consumes.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------
-- New permissions
-- -----------------------------------------------------------------------------

insert into public.permissions (key, module, description, sort) values
  ('registers.manage', 'settings', 'Register devices as tills and manage them', 1055),
  ('registers.delete', 'settings', 'Remove tills', 1056)
on conflict (key) do nothing;

update public.roles
   set permissions = array(select distinct unnest(permissions || '{registers.manage}'::text[]))
 where key = 'manager';

-- -----------------------------------------------------------------------------
-- Roles in use can't be deleted
-- -----------------------------------------------------------------------------

create or replace function private.tg_roles_in_use()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  if old.deleted_at is null and new.deleted_at is not null then
    select count(*) into v_count from public.staff where role_id = new.id and deleted_at is null;
    if v_count > 0 then
      raise exception using errcode = '23503',
        message = format('This role is still assigned to %s staff member(s). Move them to another role first.', v_count);
    end if;
  end if;
  return new;
end;
$$;

create trigger tg_11_roles_in_use
  before update on public.roles
  for each row execute function private.tg_roles_in_use();

-- -----------------------------------------------------------------------------
-- PINs
-- -----------------------------------------------------------------------------

alter table public.staff add column if not exists pin_set_at timestamptz;

comment on column public.staff.pin_set_at is 'When the PIN was last set (the PIN itself lives hashed in private.staff_pins).';

-- PIN that matches, among active staff other than p_except. Slow on purpose (bcrypt).
create or replace function private.staff_with_pin(p_pin text, p_except uuid default null)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.staff_id
    from private.staff_pins p
    join public.staff s on s.id = p.staff_id
   where s.deleted_at is null
     and s.status = 'active'
     and (p_except is null or p.staff_id <> p_except)
     and extensions.crypt(p_pin, p.pin_hash) = p.pin_hash
   limit 1;
$$;

create or replace function public.set_staff_pin(p_staff_id uuid, p_pin text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff;
  v_now timestamptz := now();
begin
  select * into v_staff from public.staff where id = p_staff_id and deleted_at is null;
  if not found then
    raise exception using errcode = 'P0002', message = 'Staff member not found.';
  end if;

  if not (private.has_permission('staff.manage')
          or (auth.uid() is not null and v_staff.user_id = auth.uid())) then
    raise exception using errcode = '42501', message = 'You can only set your own PIN.';
  end if;

  if p_pin !~ '^[0-9]{4,6}$' then
    raise exception using errcode = '22023', message = 'A PIN is 4 to 6 digits.';
  end if;

  if p_pin ~ '^(.)\1+$' or p_pin in ('1234', '12345', '123456', '4321', '654321', '0123') then
    raise exception using errcode = '22023', message = 'That PIN is too easy to guess. Pick another.';
  end if;

  if private.staff_with_pin(p_pin, p_staff_id) is not null then
    raise exception using errcode = '23505', message = 'Someone else already uses that PIN. Pick another.';
  end if;

  insert into private.staff_pins (staff_id, pin_hash, failed_attempts, locked_until, updated_at)
  values (p_staff_id, extensions.crypt(p_pin, extensions.gen_salt('bf', 6)), 0, null, v_now)
  on conflict (staff_id) do update
    set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null, updated_at = v_now;

  -- Recorded on the (audited) staff row; the PIN itself never leaves private.staff_pins.
  perform private.begin_system_action();
  update public.staff set pin_set_at = v_now where id = p_staff_id;
  perform private.end_system_action();

  return v_now;
end;
$$;

revoke all on function public.set_staff_pin(uuid, text) from public, anon;
grant execute on function public.set_staff_pin(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Registers (tills)
-- -----------------------------------------------------------------------------

create table public.registers (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id),
  name text not null,
  is_active boolean not null default true
);

select private.enable_standard_features('public.registers', 'registers');

create unique index registers_name_unique on public.registers (location_id, lower(name)) where deleted_at is null;

-- The device secret (only its hash) and fast-changing counters, kept out of the
-- audited table so they don't flood the change history.
create table private.register_tokens (
  register_id uuid primary key references public.registers (id),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  failed_approval_attempts integer not null default 0,
  approvals_locked_until timestamptz
);

create policy registers_select on public.registers
  for select to authenticated
  using (private.has_permission('registers.manage') or private.has_location_access(location_id));
create policy registers_update on public.registers
  for update to authenticated
  using (private.has_permission('registers.manage') or private.has_permission('registers.delete'))
  with check (private.has_permission('registers.manage') or private.has_permission('registers.delete'));
-- inserts go through register_device()

create or replace function private.register_from_token(p_token text)
returns public.registers
language sql
stable
security definer
set search_path = ''
as $$
  select r.*
    from private.register_tokens t
    join public.registers r on r.id = t.register_id
   where t.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and r.deleted_at is null
     and r.is_active;
$$;

create or replace function public.register_device(p_location_id uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_register_id uuid;
begin
  if not private.has_permission('registers.manage') then
    raise exception using errcode = '42501', message = 'Missing permission: registers.manage';
  end if;
  if not private.has_location_access(p_location_id) then
    raise exception using errcode = '42501', message = 'You don''t have access to that location.';
  end if;
  if not exists (select 1 from public.locations where id = p_location_id and deleted_at is null and is_active) then
    raise exception using errcode = 'P0002', message = 'That location doesn''t exist or is inactive.';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception using errcode = '22023', message = 'Give the till a name, e.g. "Front counter".';
  end if;

  insert into public.registers (location_id, name)
  values (p_location_id, trim(p_name))
  returning id into v_register_id;

  insert into private.register_tokens (register_id, token_hash)
  values (v_register_id, encode(extensions.digest(v_token, 'sha256'), 'hex'));

  -- The token is shown once; the device stores it.
  return jsonb_build_object('registerId', v_register_id, 'token', v_token);
end;
$$;

revoke all on function public.register_device(uuid, text) from public, anon;
grant execute on function public.register_device(uuid, text) to authenticated;

-- Tills page: registers the user may see, with when each was last used.
create or replace function public.list_registers()
returns table (id uuid, location_id uuid, location_name text, name text, is_active boolean, last_seen_at timestamptz, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.location_id, l.name, r.name, r.is_active, t.last_seen_at, r.created_at
    from public.registers r
    join public.locations l on l.id = r.location_id
    left join private.register_tokens t on t.register_id = r.id
   where r.deleted_at is null
     and (private.has_permission('registers.manage') or private.has_location_access(r.location_id))
   order by l.name, r.name;
$$;

revoke all on function public.list_registers() from public, anon;
grant execute on function public.list_registers() to authenticated;

-- What a till needs before anyone signs in: where it is and who can sign in there.
create or replace function public.till_info(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_location public.locations;
begin
  v_register := private.register_from_token(p_token);
  if v_register.id is null then
    raise exception using errcode = '42501', message = 'This device is not a registered till.';
  end if;

  select * into v_location from public.locations where id = v_register.location_id;

  update private.register_tokens set last_seen_at = now() where register_id = v_register.id;

  return jsonb_build_object(
    'register', jsonb_build_object('id', v_register.id, 'name', v_register.name),
    'location', jsonb_build_object('id', v_location.id, 'name', v_location.name, 'code', v_location.code),
    'business', (select jsonb_build_object('name', b.name) from public.business b where singleton),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'name', s.display_name, 'color', s.color, 'role', r.name
             ) order by s.display_name)
        from public.staff s
        join public.roles r on r.id = s.role_id
       where s.deleted_at is null
         and s.status = 'active'
         and s.user_id is not null
         and s.pin_set_at is not null
         and (s.all_locations or r.permissions @> '{*}' or v_register.location_id = any (s.location_ids))
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.till_info(text) from public;
grant execute on function public.till_info(text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- PIN login check (service role only: called by the pin-login Edge Function)
-- -----------------------------------------------------------------------------

create or replace function public.verify_staff_pin(p_token text, p_staff_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_staff public.staff;
  v_role public.roles;
  v_pin private.staff_pins;
begin
  v_register := private.register_from_token(p_token);
  if v_register.id is null then
    raise exception using errcode = '42501', message = 'This device is not a registered till.';
  end if;

  select * into v_staff from public.staff where id = p_staff_id and deleted_at is null and status = 'active';
  select * into v_role from public.roles where id = v_staff.role_id;
  select * into v_pin from private.staff_pins where staff_id = p_staff_id for update;

  if v_staff.id is null or v_staff.user_id is null or v_pin.staff_id is null then
    raise exception using errcode = '42501', message = 'This person can''t sign in with a PIN yet.';
  end if;

  if not (v_staff.all_locations or v_role.permissions @> '{*}'
          or v_register.location_id = any (v_staff.location_ids)) then
    raise exception using errcode = '42501', message = 'You don''t work at this location.';
  end if;

  if v_pin.locked_until is not null and v_pin.locked_until > now() then
    raise exception using errcode = '42501',
      message = format('Too many wrong PINs. Try again in %s minute(s).',
                       ceil(extract(epoch from v_pin.locked_until - now()) / 60)::int);
  end if;

  if extensions.crypt(coalesce(p_pin, ''), v_pin.pin_hash) <> v_pin.pin_hash then
    update private.staff_pins
       set failed_attempts = failed_attempts + 1,
           locked_until = case when failed_attempts + 1 >= 5 then now() + interval '5 minutes' end
     where staff_id = p_staff_id;
    -- the RPC must succeed for the counter to be saved, so report failure in the result
    return jsonb_build_object('ok', false, 'message', 'Wrong PIN.');
  end if;

  update private.staff_pins set failed_attempts = 0, locked_until = null where staff_id = p_staff_id;

  return jsonb_build_object('ok', true, 'userId', v_staff.user_id, 'staffId', v_staff.id);
end;
$$;

revoke all on function public.verify_staff_pin(text, uuid, text) from public, anon, authenticated;
grant execute on function public.verify_staff_pin(text, uuid, text) to service_role;

-- -----------------------------------------------------------------------------
-- Manager PIN approvals
-- -----------------------------------------------------------------------------

create table private.pin_approvals (
  id uuid primary key default gen_random_uuid(),
  register_id uuid not null references public.registers (id),
  approver_staff_id uuid not null references public.staff (id),
  requested_by uuid,
  permission text not null references public.permissions (key),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 minutes',
  used_at timestamptz
);

-- Called by the signed-in cashier's till. Returns an approval id to pass to the action.
create or replace function public.approve_with_pin(p_token text, p_pin text, p_permission text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_token private.register_tokens;
  v_approver uuid;
  v_name text;
  v_approval uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'Sign in first.';
  end if;

  v_register := private.register_from_token(p_token);
  if v_register.id is null then
    raise exception using errcode = '42501', message = 'Approvals only work on a registered till.';
  end if;

  select * into v_token from private.register_tokens where register_id = v_register.id for update;

  if v_token.approvals_locked_until is not null and v_token.approvals_locked_until > now() then
    raise exception using errcode = '42501', message = 'Too many wrong PINs on this till. Wait a few minutes.';
  end if;

  if not exists (select 1 from public.permissions where key = p_permission) then
    raise exception using errcode = '22023', message = format('Unknown permission %s', p_permission);
  end if;

  select s.id, s.display_name into v_approver, v_name
    from public.staff s
    join public.roles r on r.id = s.role_id
   where s.id = private.staff_with_pin(coalesce(p_pin, ''))
     and (r.permissions @> array[p_permission] or r.permissions @> '{*}')
     and (s.all_locations or r.permissions @> '{*}' or v_register.location_id = any (s.location_ids));

  if v_approver is null then
    update private.register_tokens
       set failed_approval_attempts = failed_approval_attempts + 1,
           approvals_locked_until = case when failed_approval_attempts + 1 >= 5
                                         then now() + interval '5 minutes' end
     where register_id = v_register.id;
    return jsonb_build_object('ok', false, 'message', 'That PIN can''t approve this.');
  end if;

  update private.register_tokens
     set failed_approval_attempts = 0, approvals_locked_until = null
   where register_id = v_register.id and failed_approval_attempts > 0;

  insert into private.pin_approvals (register_id, approver_staff_id, requested_by, permission)
  values (v_register.id, v_approver, auth.uid(), p_permission)
  returning id into v_approval;

  return jsonb_build_object('ok', true, 'approvalId', v_approval, 'approverId', v_approver, 'approverName', v_name);
end;
$$;

revoke all on function public.approve_with_pin(text, text, text) from public, anon;
grant execute on function public.approve_with_pin(text, text, text) to authenticated;

-- For future actions (refunds, discounts…): consume an approval, get the approver.
create or replace function private.consume_approval(p_approval_id uuid, p_permission text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_approver uuid;
begin
  update private.pin_approvals
     set used_at = now()
   where id = p_approval_id
     and permission = p_permission
     and used_at is null
     and expires_at > now()
     and requested_by = auth.uid()
  returning approver_staff_id into v_approver;

  if v_approver is null then
    raise exception using errcode = '42501', message = 'The approval expired or was already used. Ask again.';
  end if;

  return v_approver;
end;
$$;
