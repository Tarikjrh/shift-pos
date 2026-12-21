-- =============================================================================
-- Phase 10: manager approvals pick the manager first; PINs are no longer unique
--
-- Before: approve_with_pin(token, pin, permission) found the approver by PIN alone, so PINs
-- had to be unique, and set_staff_pin answered "someone else already uses that PIN". A
-- cashier could try every PIN on their own account to learn the PINs in use, then approve
-- their own refunds / discounts / voids with a manager's PIN.
--
-- Now:
--   approval_staff(token, permission)            who at this till's store can approve it
--   approve_with_pin(token, staff, pin, permission)  that person's PIN
-- A wrong approval PIN counts against that person (5 wrong PINs lock them for 5 minutes,
-- shared with PIN sign-in) and against the till (5 wrong in a row lock approvals on it), and is
-- written to the sign-in log ("Manager approval"). PINs only need to be unique per person,
-- so set_staff_pin no longer compares them with other people's (private.staff_with_pin goes).
-- =============================================================================

create or replace function public.set_staff_pin(p_staff_id uuid, p_pin text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_staff public.staff;
  v_now timestamptz := now();
begin
  select * into v_staff from public.staff where id = p_staff_id and deleted_at is null;
  if not found then
    raise exception using errcode = 'P0002', message = 'Staff member not found.';
  end if;

  if not (private.has_permission('staff.manage')
          or coalesce(v_staff.user_id = auth.uid(), false)) then
    raise exception using errcode = '42501', message = 'You can only set your own PIN.';
  end if;

  if p_pin !~ '^[0-9]{4,6}$' then
    raise exception using errcode = '22023', message = 'A PIN is 4 to 6 digits.';
  end if;

  if p_pin ~ '^(.)\1+$' or p_pin in ('1234', '12345', '123456', '4321', '654321', '0123') then
    raise exception using errcode = '22023', message = 'That PIN is too easy to guess. Pick another.';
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
$function$;

drop function public.approve_with_pin(text, text, text);
drop function private.staff_with_pin(text, uuid);

-- Staff at this till's store who can approve p_permission (with a PIN set), for the picker.
create or replace function public.approval_staff(p_token text, p_permission text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'Sign in first.';
  end if;
  v_register := private.register_from_token(p_token);
  if v_register.id is null then
    raise exception using errcode = '42501', message = 'Approvals only work on a registered till.';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.display_name, 'color', s.color, 'role', r.name)
                     order by s.display_name)
      from public.staff s
      join public.roles r on r.id = s.role_id and r.deleted_at is null
      join private.staff_pins p on p.staff_id = s.id
     where s.deleted_at is null
       and s.status = 'active'
       and s.id is distinct from private.current_staff_id()
       and (r.permissions @> array[p_permission] or r.permissions @> '{*}')
       and (s.all_locations or r.permissions @> '{*}' or v_register.location_id = any (s.location_ids))
  ), '[]'::jsonb);
end;
$$;

-- Refusals are returned (not raised) so the counters and the sign-in log row are kept.
create or replace function public.approve_with_pin(p_token text, p_staff_id uuid, p_pin text, p_permission text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.registers;
  v_token private.register_tokens;
  v_staff public.staff;
  v_role public.roles;
  v_pin private.staff_pins;
  v_message text;
  v_approval uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'Sign in first.';
  end if;

  v_register := private.register_from_token(p_token);
  if v_register.id is null then
    raise exception using errcode = '42501', message = 'Approvals only work on a registered till.';
  end if;

  if not exists (select 1 from public.permissions where key = p_permission) then
    raise exception using errcode = '22023', message = format('Unknown permission %s', p_permission);
  end if;

  select * into v_token from private.register_tokens where register_id = v_register.id for update;
  if v_token.approvals_locked_until is not null and v_token.approvals_locked_until > now() then
    return jsonb_build_object('ok', false,
      'message', 'Too many wrong PINs on this till. Wait a few minutes.');
  end if;

  select * into v_staff from public.staff where id = p_staff_id and deleted_at is null and status = 'active';
  select * into v_role from public.roles where id = v_staff.role_id and deleted_at is null;
  select * into v_pin from private.staff_pins where staff_id = p_staff_id for update;

  if v_staff.id is null or v_pin.staff_id is null or v_role.id is null
     or v_staff.id = private.current_staff_id()
     or not (v_role.permissions @> array[p_permission] or v_role.permissions @> '{*}')
     or not (v_staff.all_locations or v_role.permissions @> '{*}'
             or v_register.location_id = any (v_staff.location_ids)) then
    return jsonb_build_object('ok', false, 'message', 'That person can''t approve this here.');
  end if;

  if v_pin.locked_until is not null and v_pin.locked_until > now() then
    v_message := format('Too many wrong PINs. Try again in %s minute(s).',
                        ceil(extract(epoch from v_pin.locked_until - now()) / 60)::int);
    insert into public.sign_ins (staff_id, user_id, method, outcome, register_id, location_id, detail)
    values (v_staff.id, v_staff.user_id, 'pin', 'locked_out', v_register.id, v_register.location_id,
            'Manager approval');
    return jsonb_build_object('ok', false, 'message', v_message);
  end if;

  if extensions.crypt(coalesce(p_pin, ''), v_pin.pin_hash) <> v_pin.pin_hash then
    update private.staff_pins
       set failed_attempts = failed_attempts + 1,
           locked_until = case when failed_attempts + 1 >= 5 then now() + interval '5 minutes' end
     where staff_id = v_staff.id;
    update private.register_tokens
       set failed_approval_attempts = failed_approval_attempts + 1,
           approvals_locked_until = case when failed_approval_attempts + 1 >= 5
                                         then now() + interval '5 minutes' end
     where register_id = v_register.id;
    insert into public.sign_ins (staff_id, user_id, method, outcome, register_id, location_id, detail)
    values (v_staff.id, v_staff.user_id, 'pin', 'wrong_pin', v_register.id, v_register.location_id,
            case when v_pin.failed_attempts + 1 >= 5 then 'Manager approval, locked for 5 minutes'
                 else 'Manager approval' end);
    return jsonb_build_object('ok', false, 'message', 'Wrong PIN.');
  end if;

  update private.staff_pins set failed_attempts = 0, locked_until = null
   where staff_id = v_staff.id and (failed_attempts > 0 or locked_until is not null);
  update private.register_tokens set failed_approval_attempts = 0, approvals_locked_until = null
   where register_id = v_register.id and failed_approval_attempts > 0;

  insert into private.pin_approvals (register_id, approver_staff_id, requested_by, permission)
  values (v_register.id, v_staff.id, auth.uid(), p_permission)
  returning id into v_approval;

  return jsonb_build_object('ok', true, 'approvalId', v_approval, 'approverId', v_staff.id,
                            'approverName', v_staff.display_name);
end;
$$;

revoke all on function public.approval_staff(text, text) from public, anon;
revoke all on function public.approve_with_pin(text, uuid, text, text) from public, anon;
grant execute on function public.approval_staff(text, text) to authenticated;
grant execute on function public.approve_with_pin(text, uuid, text, text) to authenticated;
