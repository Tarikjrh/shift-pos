-- Foundation: standard columns, soft delete, delete block, audit log, permissions.
-- Run with: yarn db:test
begin;

create extension if not exists pgtap with schema extensions;

select plan(30);

-- ---------------------------------------------------------------------------
-- Fixture: a throwaway table with standard features (rolled back at the end)
-- ---------------------------------------------------------------------------
create table public.tst_widgets (
  id uuid primary key default gen_random_uuid(),
  name text not null
);
select private.enable_standard_features('public.tst_widgets', 'widgets');

create policy tst_select on public.tst_widgets for select to authenticated using (true);
create policy tst_insert on public.tst_widgets for insert to authenticated with check (true);
create policy tst_update on public.tst_widgets for update to authenticated using (true) with check (true);
create policy tst_delete on public.tst_widgets for delete to authenticated using (true);

select has_column('public', 'tst_widgets', 'deleted_by', 'standard columns are added');
select is(
  (select module from private.standard_tables where table_name = 'public.tst_widgets'::regclass),
  'widgets',
  'table is registered with its module'
);
select throws_ok(
  $$ select private.enable_standard_features('public.audit_log', 'audit') $$,
  'P0001', null,
  'tables without an id uuid column are refused'
);

-- ---------------------------------------------------------------------------
-- Acting as a staff member who may edit and delete widgets
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', json_build_object(
  'sub', '11111111-1111-1111-1111-111111111111',
  'role', 'authenticated',
  'app_role', 'manager',
  'staff_id', '22222222-2222-2222-2222-222222222222',
  'app_permissions', json_build_array('widgets.manage', 'widgets.delete'),
  'location_ids', json_build_array('33333333-3333-3333-3333-333333333333')
)::text, true);
select set_config('request.headers', '{"x-device-id":"till-1","x-location-id":"33333333-3333-3333-3333-333333333333"}', true);

select ok(not private.is_privileged(), 'app users are not privileged');
select ok(private.has_permission('widgets.delete'), 'has a granted permission');
select ok(not private.has_permission('sales.refund'), 'lacks a permission it was not given');
select ok(private.has_location_access('33333333-3333-3333-3333-333333333333'), 'has access to an assigned location');
select ok(not private.has_location_access('44444444-4444-4444-4444-444444444444'), 'no access to other locations');

insert into public.tst_widgets (id, name, created_by)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'Hammer', '99999999-9999-9999-9999-999999999999');

select is(
  (select created_by from public.tst_widgets where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '11111111-1111-1111-1111-111111111111'::uuid,
  'insert stamps created_by with the real user, ignoring a spoofed value'
);

update public.tst_widgets set name = 'Big hammer', created_by = '99999999-9999-9999-9999-999999999999'
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';

select is(
  (select created_by from public.tst_widgets where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '11111111-1111-1111-1111-111111111111'::uuid,
  'update cannot rewrite created_by'
);
select is(
  (select updated_by from public.tst_widgets where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '11111111-1111-1111-1111-111111111111'::uuid,
  'update stamps updated_by'
);

-- a no-op update must not create an audit row
update public.tst_widgets set name = 'Big hammer' where id = 'aaaaaaaa-0000-0000-0000-000000000001';

update public.tst_widgets set deleted_at = '2000-01-01' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is(
  (select deleted_by from public.tst_widgets where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '11111111-1111-1111-1111-111111111111'::uuid,
  'soft delete stamps deleted_by'
);
select ok(
  (select deleted_at > '2000-01-01' from public.tst_widgets where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'soft delete uses the server time, not a client-supplied one'
);

select throws_ok(
  $$ update public.tst_widgets set name = 'Sneaky' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '55000', null,
  'deleted records cannot be edited'
);

update public.tst_widgets set deleted_at = null where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select ok(
  (select deleted_at is null and deleted_by is null from public.tst_widgets where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'restore clears the deleted stamps'
);

select throws_ok(
  $$ delete from public.tst_widgets where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501', null,
  'hard delete is blocked'
);

-- audit log is not readable without audit.view, and never writable by users
select is((select count(*)::int from public.audit_log), 0, 'audit log is hidden without audit.view');
select throws_ok(
  $$ insert into public.audit_log (table_name, record_id, action, via) values ('x', gen_random_uuid(), 'insert', 'app') $$,
  '42501', null,
  'users cannot write to the audit log'
);

-- ---------------------------------------------------------------------------
-- Acting as a staff member without the delete permission
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', json_build_object(
  'sub', '55555555-5555-5555-5555-555555555555',
  'role', 'authenticated',
  'app_permissions', json_build_array('audit.view')
)::text, true);

select throws_ok(
  $$ update public.tst_widgets set deleted_at = now() where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501', 'Missing permission: widgets.delete',
  'soft delete requires <module>.delete'
);

-- With audit.view, the history is readable.
select is(
  (select array_agg(action order by id) from public.audit_log
    where table_name = 'tst_widgets' and record_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  array['insert', 'update', 'soft_delete', 'restore'],
  'audit log records insert, update, soft delete and restore (and skips no-op updates)'
);
select is(
  (select changed_fields from public.audit_log
    where table_name = 'tst_widgets' and action = 'update'),
  array['name'],
  'audit log lists the changed fields'
);
select is(
  (select row(actor_id, staff_id, actor_role, device_id, location_id, via)::text from public.audit_log
    where table_name = 'tst_widgets' and action = 'insert'),
  row('11111111-1111-1111-1111-111111111111'::uuid, '22222222-2222-2222-2222-222222222222'::uuid,
      'manager', 'till-1', '33333333-3333-3333-3333-333333333333'::uuid, 'app')::text,
  'audit log records who, from which device and location'
);
select is(
  (select old_data ->> 'name' || ' -> ' || (new_data ->> 'name') from public.audit_log
    where table_name = 'tst_widgets' and action = 'update'),
  'Hammer -> Big hammer',
  'audit log keeps old and new values'
);

-- wildcard permission
select set_config('request.jwt.claims', json_build_object(
  'sub', '66666666-6666-6666-6666-666666666666', 'role', 'authenticated',
  'app_permissions', json_build_array('*'), 'location_ids', json_build_array('*')
)::text, true);
select ok(private.has_permission('anything.at_all'), 'the * permission grants everything');
select ok(private.has_location_access(gen_random_uuid()), 'the * location grants every location');

-- ---------------------------------------------------------------------------
-- Back to a privileged session
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);

select ok(private.is_privileged(), 'direct database sessions are privileged');

select throws_ok(
  $$ update public.audit_log set action = 'delete' $$,
  '42501', null,
  'audit log rows cannot be changed, even by admins'
);
select throws_ok(
  $$ delete from public.tst_widgets $$,
  '42501', null,
  'hard delete is blocked for admins too unless explicitly allowed'
);

set local app.allow_hard_delete = 'on';
delete from public.tst_widgets where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is(
  (select action from public.audit_log where table_name = 'tst_widgets' order by id desc limit 1),
  'delete',
  'an explicitly allowed hard delete is still audited'
);
select is(
  (select via from public.audit_log where table_name = 'tst_widgets' order by id desc limit 1),
  'system',
  'changes without a user are marked as system'
);

select * from finish();
rollback;
