-- =============================================================================
-- Phase 10: security hardening (found by the RLS & permission audit)
--
-- 1. The audit log follows the rules of the table each row came from. Before, anyone with
--    audit.view read every row: a manager (no payroll rights) could read salaries, advances
--    and payslip lines; hidden costs (product_variants.cost, purchase unit costs, supplier
--    last costs) showed to people without cost rights; and rows weren't limited to the
--    reader's stores. Now a row is visible only with audit.view AND if the record itself is
--    visible to the reader today (through that table's own RLS), plus cost rights for tables
--    that carry hidden costs. The app keeps reading public.audit_log as before.
-- 2. anon (the public API key, before sign-in) loses every table, view and sequence privilege
--    in public and the use of the private schema. It never needed them (RLS already returned
--    nothing): signed-out screens use get_public_branding / setup_status / till_info /
--    till_time_clock, which stay callable.
-- 3. Functions in private are no longer executable by PUBLIC / anon. Signed-in users keep
--    EXECUTE on the helpers that run as them (RLS policies, views, triggers and functions that
--    aren't SECURITY DEFINER), but not on the SECURITY DEFINER internals (PIN lookup, till
--    token, approvals, report builders...) that only other definer functions call.
-- 4. Signed-in users lose DELETE / TRUNCATE / REFERENCES / TRIGGER on public tables (nothing is
--    hard-deleted; TRUNCATE skips RLS and row triggers), and write rights on views.
-- 5. Editing a row through the API needs the table's manage permission. The update policies
--    let `<module>.delete` in too (a soft delete is an UPDATE), so someone with only the delete
--    right (a custom role) could change any column, or change columns while deleting and then
--    restore. private.tg_stamp now refuses any change other than the delete stamps from a
--    signed-in user without the manage permission. Server functions (SECURITY DEFINER) are
--    unaffected: they check their own permissions.
-- 6. NULL-safe identity checks: set_staff_pin let any signed-in user set the PIN of a staff
--    member without a login (user_id null made `user_id = auth.uid()` NULL, and `not (false or
--    null)` doesn't raise). The client-note author check had the same shape.
--
-- `02_security.test.sql` checks these rules over the whole schema, so new tables and
-- functions are held to them too.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Audit log visibility
-- -----------------------------------------------------------------------------

-- Location of a purchase document line (its order / receipt / return). The documents
-- themselves have no table grants (the app reads the *_list views), so this looks them up
-- as the owner and returns only the location id.
create or replace function private.purchase_line_location(p_table text, p_data jsonb)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case p_table
    when 'purchase_order_items' then
      (select o.location_id from public.purchase_orders o where o.id = (p_data ->> 'purchase_order_id')::uuid)
    when 'purchase_receipt_items' then
      (select r.location_id from public.purchase_receipts r where r.id = (p_data ->> 'receipt_id')::uuid)
    when 'purchase_return_items' then
      (select r.location_id from public.purchase_returns r where r.id = (p_data ->> 'return_id')::uuid)
  end;
$$;

-- Can the caller read this audit row? Needs audit.view, and the record must be visible to
-- the caller through its own table's RLS (soft-deleted rows stay in their tables, so their
-- history stays readable to whoever could read them). Tables with hidden cost columns also
-- need the matching cost right, since old/new data carry every column.
create or replace function private.can_see_audit_row(p_table text, p_record_id uuid, p_data jsonb)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_table regclass;
  v_visible boolean;
begin
  if not private.has_permission('audit.view') then
    return false;
  end if;
  if private.is_privileged() then
    return true;
  end if;

  -- hidden costs
  if p_table = 'product_variants' and not private.has_permission('products.view_cost') then
    return false;
  end if;
  if p_table in ('supplier_variants', 'purchase_order_items', 'purchase_receipt_items', 'purchase_return_items')
     and not private.can_see_purchase_costs() then
    return false;
  end if;

  -- purchase documents: no table grants, same rules as their list views
  if p_table in ('purchase_orders', 'purchase_receipts', 'purchase_returns') then
    return private.has_permission('purchasing.view')
       and private.has_location_access((p_data ->> 'location_id')::uuid);
  end if;
  if p_table in ('purchase_order_items', 'purchase_receipt_items', 'purchase_return_items') then
    return private.has_permission('purchasing.view')
       and private.has_location_access(private.purchase_line_location(p_table, p_data));
  end if;

  -- everything else: the record itself, through its table's RLS
  v_table := to_regclass(format('public.%I', p_table));
  if v_table is null or not has_any_column_privilege(v_table, 'select') then
    return false;
  end if;
  execute format('select exists (select 1 from public.%I t where t.id = $1)', p_table)
     into v_visible
    using p_record_id;
  return v_visible;
end;
$$;

revoke all on function private.can_see_audit_row(text, uuid, jsonb) from public, anon;
revoke all on function private.purchase_line_location(text, jsonb) from public, anon;
grant execute on function private.can_see_audit_row(text, uuid, jsonb) to authenticated;
grant execute on function private.purchase_line_location(text, jsonb) to authenticated;

drop policy audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log
  for select to authenticated
  using (private.can_see_audit_row(table_name, record_id, coalesce(new_data, old_data)));

-- -----------------------------------------------------------------------------
-- 2. anon: nothing in public but the four signed-out functions
-- -----------------------------------------------------------------------------

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon;

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname not in ('get_public_branding', 'setup_status', 'till_info', 'till_time_clock')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
  end loop;
end;
$$;

revoke usage on schema private from anon;

-- -----------------------------------------------------------------------------
-- 3. private functions: no PUBLIC EXECUTE; definer internals only for other definer code
-- -----------------------------------------------------------------------------

-- (Postgres still gives new functions EXECUTE for PUBLIC: that default can only be changed for
-- every schema at once, which would also close the tests' pg_temp helpers. anon can't reach
-- private without USAGE on the schema, and 02_security.test.sql fails on any new SECURITY
-- DEFINER function in private that signed-in users can execute without needing to.)
do $$
declare
  f record;
begin
  for f in
    with fns as (
      select p.oid, p.oid::regprocedure as sig, p.proname, p.prosecdef
        from pg_proc p
       where p.pronamespace = 'private'::regnamespace
    ),
    -- code that runs as the signed-in user and may call a private function
    caller_code as (
      select coalesce(qual, '') || ' ' || coalesce(with_check, '') as body from pg_policies
      union all
      select definition from pg_views where schemaname in ('public', 'private', 'storage')
      union all
      select p.prosrc from pg_proc p
       where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and not p.prosecdef
    )
    select fns.sig,
           -- keep what signed-in users have today, minus definer functions no user code calls
           has_function_privilege('authenticated', fns.oid, 'execute')
             and (not fns.prosecdef
                  or exists (select 1 from caller_code c where c.body ~ ('private\.' || fns.proname || '\M')))
             as for_users,
           has_function_privilege('service_role', fns.oid, 'execute') as for_service
      from fns
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.for_service then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
    if f.for_users then
      execute format('grant execute on function %s to authenticated', f.sig);
    else
      execute format('revoke all on function %s from authenticated', f.sig);
    end if;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Table and view privileges of signed-in users
-- -----------------------------------------------------------------------------

revoke delete, truncate, references, trigger on all tables in schema public from authenticated;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;

do $$
declare
  v record;
begin
  for v in select c.oid::regclass as rel from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
  loop
    execute format('revoke insert, update, delete, truncate, references, trigger on %s from authenticated', v.rel);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Edits need the manage permission, not only delete
-- -----------------------------------------------------------------------------

create or replace function private.tg_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_module text := tg_argv[0];
  v_uid uuid := auth.uid();
  v_manage text;
  v_skip text[];
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := coalesce(v_uid, new.created_by);
    new.updated_at := new.created_at;
    new.updated_by := new.created_by;
    new.deleted_at := null;
    new.deleted_by := null;
    return new;
  end if;

  -- A direct write from the API (not a server function): anything beyond the delete stamps
  -- needs the permission the table's update policy names for editing.
  if current_user = 'authenticated' then
    v_manage := case tg_table_name
      when 'business' then 'settings.manage'
      when 'tax_classes' then 'settings.manage'
      when 'staff_pay' then 'payroll.run'
      when 'commission_rules' then 'payroll.run'
      else v_module || '.manage'
    end;
    if not private.has_permission(v_manage) then
      select coalesce(array_agg(a.attname::text), '{}') into v_skip
        from pg_attribute a
       where a.attrelid = tg_relid and a.attgenerated <> '' and not a.attisdropped;
      v_skip := v_skip || '{created_at,created_by,updated_at,updated_by,deleted_at,deleted_by}'::text[];
      if (to_jsonb(new) - v_skip) is distinct from (to_jsonb(old) - v_skip) then
        raise exception using
          errcode = '42501',
          message = format('Missing permission: %s', v_manage);
      end if;
    end if;
  end if;

  -- UPDATE: creation stamps can't be rewritten.
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  new.updated_at := now();
  new.updated_by := v_uid;

  if old.deleted_at is null and new.deleted_at is not null then
    -- soft delete
    if not private.has_permission(v_module || '.delete') then
      raise exception using
        errcode = '42501',
        message = format('Missing permission: %s.delete', v_module);
    end if;
    new.deleted_at := now();
    new.deleted_by := v_uid;
  elsif old.deleted_at is not null and new.deleted_at is null then
    -- restore
    if not private.has_permission(v_module || '.delete') then
      raise exception using
        errcode = '42501',
        message = format('Missing permission: %s.delete', v_module);
    end if;
    new.deleted_by := null;
  elsif old.deleted_at is not null then
    -- still deleted: only system processes may touch it
    if not private.is_privileged() then
      raise exception using
        errcode = '55000',
        message = 'This record is deleted. Restore it before editing.';
    end if;
    new.deleted_at := old.deleted_at;
    new.deleted_by := old.deleted_by;
  end if;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. NULL-safe identity checks
-- -----------------------------------------------------------------------------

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
$function$;

create or replace function private.tg_client_notes_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.body := trim(new.body);
  if tg_op = 'INSERT' then
    new.staff_id := private.current_staff_id();
    return new;
  end if;

  new.client_id := old.client_id;
  new.staff_id := old.staff_id;
  if new.body is distinct from old.body
     and not (private.is_privileged() or coalesce(old.staff_id = private.current_staff_id(), false)) then
    raise exception using errcode = '42501', message = 'Only the person who wrote a note can edit it.';
  end if;
  return new;
end;
$function$;
