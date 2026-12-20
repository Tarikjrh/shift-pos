-- =============================================================================
-- Shift POS: foundation
--
-- Infrastructure every business table builds on:
--   * private schema for helpers (not exposed through the API)
--   * permission helpers that read claims from the JWT
--   * standard columns: created/updated/deleted (+ by whom)
--   * soft delete only: hard deletes are blocked
--   * append-only audit log of every change
--
-- How to use it for a new table (see supabase/README.md):
--
--   create table public.things (
--     id uuid primary key default gen_random_uuid(),
--     ...
--   );
--   select private.enable_standard_features('public.things', 'things');
--   -- then add RLS policies using private.has_permission('things.view'), etc.
-- =============================================================================

create extension if not exists pg_trgm with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
-- RLS policies run as the calling role and need to reach the helpers.
grant usage on schema private to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Claims & permissions
--
-- The custom access token hook (phase 1) adds these claims to the JWT:
--   app_role        text     e.g. 'manager'
--   app_permissions text[]   e.g. ['sales.refund', 'stock.adjust'] or ['*']
--   staff_id        uuid
--   location_ids    text[]   location uuids the user may access, or ['*']
-- -----------------------------------------------------------------------------

-- True for the service role, and for direct database sessions (migrations,
-- SQL editor) that carry no JWT. Never true for app users, even inside a
-- SECURITY DEFINER function, because it doesn't look at current_user.
create or replace function private.is_privileged()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or (auth.jwt() is null and session_user <> 'authenticator');
$$;

create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.is_privileged()
      or coalesce(auth.jwt() -> 'app_permissions' ? p_permission, false)
      or coalesce(auth.jwt() -> 'app_permissions' ? '*', false);
$$;

create or replace function private.current_staff_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(auth.jwt() ->> 'staff_id', '')::uuid;
$$;

create or replace function private.has_location_access(p_location_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.is_privileged()
      or coalesce(auth.jwt() -> 'location_ids' ? p_location_id::text, false)
      or coalesce(auth.jwt() -> 'location_ids' ? '*', false);
$$;

-- Reads a request header sent by the app (e.g. x-device-id). Null outside API calls.
create or replace function private.request_header(p_name text)
returns text
language plpgsql
stable
set search_path = ''
as $$
begin
  return nullif(current_setting('request.headers', true), '')::jsonb ->> lower(p_name);
exception
  when others then
    return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- Audit log (append-only)
-- -----------------------------------------------------------------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  table_name text not null,
  record_id uuid not null,
  action text not null check (action in ('insert', 'update', 'soft_delete', 'restore', 'delete')),
  changed_fields text[],
  old_data jsonb,
  new_data jsonb,
  actor_id uuid,
  staff_id uuid,
  actor_role text,
  device_id text,
  location_id uuid,
  ip text,
  via text not null check (via in ('app', 'system'))
);

comment on table public.audit_log is
  'Append-only history of every change to tables with standard features. Written by private.tg_audit().';

create index audit_log_record_idx on public.audit_log (table_name, record_id, created_at desc);
create index audit_log_actor_idx on public.audit_log (actor_id, created_at desc);
create index audit_log_created_idx on public.audit_log (created_at desc);

alter table public.audit_log enable row level security;

create policy audit_log_select on public.audit_log
  for select to authenticated
  using (private.has_permission('audit.view'));

-- Only the audit trigger (SECURITY DEFINER) writes here.
revoke insert, update, delete, truncate on public.audit_log from anon, authenticated;

create or replace function private.tg_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = '42501',
    message = format('%I.%I is append-only', tg_table_schema, tg_table_name);
end;
$$;

create trigger audit_log_immutable
  before update or delete on public.audit_log
  for each row execute function private.tg_immutable();

-- -----------------------------------------------------------------------------
-- Trigger functions
-- -----------------------------------------------------------------------------

-- BEFORE INSERT/UPDATE: maintain created/updated/deleted stamps, guard soft
-- delete and restore with '<module>.delete', refuse edits to deleted rows.
-- tg_argv[0] = module name (e.g. 'products').
create or replace function private.tg_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_module text := tg_argv[0];
  v_uid uuid := auth.uid();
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

-- BEFORE DELETE: nothing is ever hard-deleted. Privileged maintenance can
-- opt out per transaction with: set local app.allow_hard_delete = 'on';
create or replace function private.tg_block_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.allow_hard_delete', true), '') = 'on'
     and private.is_privileged() then
    return old;
  end if;

  raise exception using
    errcode = '42501',
    message = format('Hard delete is not allowed on %I.%I. Set deleted_at instead.',
                     tg_table_schema, tg_table_name);
end;
$$;

-- AFTER INSERT/UPDATE/DELETE: write the audit row.
create or replace function private.tg_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_action text;
  v_changed text[];
  v_location text := private.request_header('x-location-id');
  v_ip text := split_part(coalesce(private.request_header('x-forwarded-for'), ''), ',', 1);
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    v_action := 'insert';
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    v_action := 'delete';
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);

    select array_agg(n.key order by n.key)
      into v_changed
      from jsonb_each(v_new) as n
     where n.key not in ('updated_at', 'updated_by')
       and n.value is distinct from v_old -> n.key;

    -- Nothing meaningful changed: don't log.
    if v_changed is null then
      return null;
    end if;

    v_action := case
      when v_old ->> 'deleted_at' is null and v_new ->> 'deleted_at' is not null then 'soft_delete'
      when v_old ->> 'deleted_at' is not null and v_new ->> 'deleted_at' is null then 'restore'
      else 'update'
    end;
  end if;

  insert into public.audit_log (
    table_name, record_id, action, changed_fields, old_data, new_data,
    actor_id, staff_id, actor_role, device_id, location_id, ip, via
  ) values (
    tg_table_name,
    (coalesce(v_new, v_old) ->> 'id')::uuid,
    v_action,
    v_changed,
    v_old,
    v_new,
    auth.uid(),
    private.current_staff_id(),
    auth.jwt() ->> 'app_role',
    private.request_header('x-device-id'),
    case when v_location ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         then v_location::uuid end,
    nullif(trim(v_ip), ''),
    case when auth.uid() is null then 'system' else 'app' end
  );

  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- enable_standard_features(table, module)
-- Adds the standard columns, enables RLS and attaches the stamp, block-delete
-- and audit triggers. Safe to run again. The table must have an `id uuid` key.
-- -----------------------------------------------------------------------------

create table private.standard_tables (
  table_name regclass primary key,
  module text not null,
  enabled_at timestamptz not null default now()
);

create or replace function private.enable_standard_features(p_table regclass, p_module text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_module !~ '^[a-z][a-z0-9_]*$' then
    raise exception 'Module name must be snake_case, got %', p_module;
  end if;

  if not exists (
    select 1
      from pg_attribute
     where attrelid = p_table
       and attname = 'id'
       and atttypid = 'uuid'::regtype
       and not attisdropped
  ) then
    raise exception '% needs an "id uuid" column to be audited', p_table;
  end if;

  execute format($sql$
    alter table %s
      add column if not exists created_at timestamptz not null default now(),
      add column if not exists created_by uuid,
      add column if not exists updated_at timestamptz not null default now(),
      add column if not exists updated_by uuid,
      add column if not exists deleted_at timestamptz,
      add column if not exists deleted_by uuid
  $sql$, p_table);

  execute format('alter table %s enable row level security', p_table);

  execute format('drop trigger if exists tg_00_stamp on %s', p_table);
  execute format(
    'create trigger tg_00_stamp before insert or update on %s
       for each row execute function private.tg_stamp(%L)', p_table, p_module);

  execute format('drop trigger if exists tg_00_block_delete on %s', p_table);
  execute format(
    'create trigger tg_00_block_delete before delete on %s
       for each row execute function private.tg_block_delete()', p_table);

  execute format('drop trigger if exists tg_zz_audit on %s', p_table);
  execute format(
    'create trigger tg_zz_audit after insert or update or delete on %s
       for each row execute function private.tg_audit()', p_table);

  insert into private.standard_tables (table_name, module)
  values (p_table, p_module)
  on conflict (table_name) do update set module = excluded.module;
end;
$$;

-- -----------------------------------------------------------------------------
-- Function privileges
-- -----------------------------------------------------------------------------

revoke all on all functions in schema private from public, anon, authenticated;

grant execute on function
  private.is_privileged(),
  private.has_permission(text),
  private.current_staff_id(),
  private.has_location_access(uuid),
  private.request_header(text)
to anon, authenticated, service_role;
