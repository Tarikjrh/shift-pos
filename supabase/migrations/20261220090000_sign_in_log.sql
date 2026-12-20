-- =============================================================================
-- Shift POS: sign-in log
--
-- Who signed in, how, where and when, including failed PIN attempts.
--   * PIN sign-ins at tills: logged by verify_staff_pin() (every attempt).
--   * Email/password and other interactive sign-ins: logged by the custom
--     access token hook (token refreshes are ignored). Logging never blocks a
--     sign-in: errors while logging are swallowed.
-- Append-only. Readable with audit.view; staff can read their own.
-- =============================================================================

create table public.sign_ins (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  staff_id uuid references public.staff (id),
  user_id uuid,
  method text not null check (method in ('pin', 'password', 'invite', 'recovery', 'magic_link', 'other')),
  outcome text not null check (outcome in ('success', 'wrong_pin', 'locked_out', 'not_allowed')),
  register_id uuid references public.registers (id),
  location_id uuid references public.locations (id),
  detail text
);

comment on table public.sign_ins is 'Append-only log of sign-ins and failed PIN attempts.';

create index sign_ins_created_idx on public.sign_ins (created_at desc);
create index sign_ins_staff_idx on public.sign_ins (staff_id, created_at desc);
create index sign_ins_register_idx on public.sign_ins (register_id, created_at desc);

alter table public.sign_ins enable row level security;

create policy sign_ins_select on public.sign_ins
  for select to authenticated
  using (
    private.has_permission('audit.view')
    or (staff_id is not null and staff_id = private.current_staff_id())
  );

revoke insert, update, delete, truncate on public.sign_ins from anon, authenticated;

create trigger sign_ins_immutable
  before update or delete on public.sign_ins
  for each row execute function private.tg_immutable();

-- The auth hook writes email/password sign-ins.
grant select, insert on public.sign_ins to supabase_auth_admin;
create policy sign_ins_auth_hook on public.sign_ins for all to supabase_auth_admin using (true) with check (true);

-- -----------------------------------------------------------------------------
-- verify_staff_pin: now logs every attempt. Refusals are returned (not raised)
-- so the log row and lockout counters are saved.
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
  v_message text;
begin
  v_register := private.register_from_token(p_token);
  if v_register.id is null then
    raise exception using errcode = '42501', message = 'This device is not a registered till.';
  end if;

  select * into v_staff from public.staff where id = p_staff_id and deleted_at is null and status = 'active';
  select * into v_role from public.roles where id = v_staff.role_id;
  select * into v_pin from private.staff_pins where staff_id = p_staff_id for update;

  if v_staff.id is null or v_staff.user_id is null or v_pin.staff_id is null then
    v_message := 'This person can''t sign in with a PIN yet.';
    insert into public.sign_ins (staff_id, user_id, method, outcome, register_id, location_id, detail)
    values (v_staff.id, v_staff.user_id, 'pin', 'not_allowed', v_register.id, v_register.location_id, v_message);
    return jsonb_build_object('ok', false, 'message', v_message);
  end if;

  if not (v_staff.all_locations or v_role.permissions @> '{*}'
          or v_register.location_id = any (v_staff.location_ids)) then
    v_message := 'You don''t work at this location.';
    insert into public.sign_ins (staff_id, user_id, method, outcome, register_id, location_id, detail)
    values (v_staff.id, v_staff.user_id, 'pin', 'not_allowed', v_register.id, v_register.location_id, v_message);
    return jsonb_build_object('ok', false, 'message', v_message);
  end if;

  if v_pin.locked_until is not null and v_pin.locked_until > now() then
    v_message := format('Too many wrong PINs. Try again in %s minute(s).',
                        ceil(extract(epoch from v_pin.locked_until - now()) / 60)::int);
    insert into public.sign_ins (staff_id, user_id, method, outcome, register_id, location_id, detail)
    values (v_staff.id, v_staff.user_id, 'pin', 'locked_out', v_register.id, v_register.location_id, v_message);
    return jsonb_build_object('ok', false, 'message', v_message);
  end if;

  if extensions.crypt(coalesce(p_pin, ''), v_pin.pin_hash) <> v_pin.pin_hash then
    update private.staff_pins
       set failed_attempts = failed_attempts + 1,
           locked_until = case when failed_attempts + 1 >= 5 then now() + interval '5 minutes' end
     where staff_id = p_staff_id;
    insert into public.sign_ins (staff_id, user_id, method, outcome, register_id, location_id, detail)
    values (v_staff.id, v_staff.user_id, 'pin', 'wrong_pin', v_register.id, v_register.location_id,
            case when v_pin.failed_attempts + 1 >= 5 then 'Locked for 5 minutes' end);
    return jsonb_build_object('ok', false, 'message', 'Wrong PIN.');
  end if;

  update private.staff_pins set failed_attempts = 0, locked_until = null where staff_id = p_staff_id;

  insert into public.sign_ins (staff_id, user_id, method, outcome, register_id, location_id)
  values (v_staff.id, v_staff.user_id, 'pin', 'success', v_register.id, v_register.location_id);

  return jsonb_build_object('ok', true, 'userId', v_staff.user_id, 'staffId', v_staff.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Access token hook: same claims as before, plus logging interactive sign-ins.
-- PIN sign-ins arrive here as 'magiclink'/'otp' and are already logged above.
-- -----------------------------------------------------------------------------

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
  select s.id, s.all_locations, s.location_ids, r.key as role_key, r.permissions
    into v_staff
    from public.staff s
    join public.roles r on r.id = s.role_id and r.deleted_at is null
   where s.user_id = (event ->> 'user_id')::uuid
     and s.deleted_at is null
     and s.status = 'active';

  if not found then
    v_claims := v_claims
      || jsonb_build_object('app_role', null, 'app_permissions', '[]'::jsonb,
                            'staff_id', null, 'location_ids', '[]'::jsonb);
  else
    v_claims := v_claims || jsonb_build_object(
      'app_role', v_staff.role_key,
      'app_permissions', to_jsonb(v_staff.permissions),
      'staff_id', v_staff.id,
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
