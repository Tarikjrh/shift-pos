-- Phase 1: permissions, roles, business, locations, staff, access token hook.
begin;

create extension if not exists pgtap with schema extensions;

select plan(39);

-- Helper: act as an app user with the given permissions.
create or replace function pg_temp.act_as(p_uid uuid, p_permissions text[], p_locations text[] default '{}')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_uid, 'role', 'authenticated',
    'app_permissions', p_permissions, 'location_ids', p_locations
  )::text, true);
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the system)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@test.local'),
  ('a0000000-0000-0000-0000-000000000002', 'manager@test.local'),
  ('a0000000-0000-0000-0000-000000000003', 'cashier@test.local');

insert into public.locations (id, name, code, type) values
  ('b0000000-0000-0000-0000-000000000001', 'Downtown', 'DT', 'store'),
  ('b0000000-0000-0000-0000-000000000002', 'Warehouse', 'WH', 'warehouse');

insert into public.staff (id, user_id, first_name, last_name, role_id, all_locations) values
  ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Olivia', 'Owner',
   (select id from public.roles where key = 'admin'), true);
insert into public.staff (id, user_id, first_name, role_id, location_ids) values
  ('c0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002', 'Mona',
   (select id from public.roles where key = 'manager'), '{b0000000-0000-0000-0000-000000000001}'),
  ('c0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000003', 'Cyril',
   (select id from public.roles where key = 'staff'), '{b0000000-0000-0000-0000-000000000001}');

-- ---------------------------------------------------------------------------
-- Seed data
-- ---------------------------------------------------------------------------
select ok((select count(*) from public.permissions) >= 40, 'permission catalog is seeded');
select results_eq(
  $$ select key from public.roles where is_system order by key $$,
  array['admin', 'client', 'manager', 'staff', 'warehouse'],
  'the five system roles are seeded'
);
select is((select permissions from public.roles where key = 'admin'), '{*}'::text[], 'admin has every permission');
select is((select permissions from public.roles where key = 'client'), '{}'::text[], 'client role has no permissions');
select ok(
  not exists (
    select 1 from public.roles r, unnest(r.permissions) p
     where p <> '*' and not exists (select 1 from public.permissions where key = p)
  ),
  'every seeded role permission exists in the catalog'
);
select is((select count(*)::int from public.business), 1, 'exactly one business row');

-- ---------------------------------------------------------------------------
-- Access token hook
-- ---------------------------------------------------------------------------
select is(
  public.custom_access_token_hook(
    '{"user_id":"a0000000-0000-0000-0000-000000000002","claims":{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}}'
  ) -> 'claims' ->> 'app_role',
  'manager',
  'hook adds the role'
);
select ok(
  (public.custom_access_token_hook(
    '{"user_id":"a0000000-0000-0000-0000-000000000002","claims":{}}'
  ) -> 'claims' -> 'app_permissions') ? 'sales.refund',
  'hook adds the role permissions'
);
update public.staff set language = 'ar' where user_id = 'a0000000-0000-0000-0000-000000000002';
select is(
  public.custom_access_token_hook('{"user_id":"a0000000-0000-0000-0000-000000000002","claims":{}}') -> 'claims' ->> 'app_language',
  'ar',
  'hook adds the person''s language'
);
select ok(
  (public.custom_access_token_hook('{"user_id":"a0000000-0000-0000-0000-0000000000ff","claims":{}}') -> 'claims') ? 'app_language',
  'hook clears the language for someone who isn''t staff'
);
select is(
  public.custom_access_token_hook('{"user_id":"a0000000-0000-0000-0000-000000000002","claims":{}}') -> 'claims' -> 'location_ids',
  '["b0000000-0000-0000-0000-000000000001"]'::jsonb,
  'hook adds assigned locations'
);
select is(
  public.custom_access_token_hook('{"user_id":"a0000000-0000-0000-0000-000000000001","claims":{}}') -> 'claims' -> 'location_ids',
  '["*"]'::jsonb,
  'admins get every location'
);
select is(
  public.custom_access_token_hook('{"user_id":"a0000000-0000-0000-0000-000000000002","claims":{}}') -> 'claims' ->> 'staff_id',
  'c0000000-0000-0000-0000-000000000002',
  'hook adds the staff id'
);
select is(
  public.custom_access_token_hook('{"user_id":"a0000000-0000-0000-0000-000000000099","claims":{"role":"authenticated"}}') -> 'claims' -> 'app_permissions',
  '[]'::jsonb,
  'a login with no staff record gets no permissions'
);
select is(
  public.custom_access_token_hook('{"user_id":"a0000000-0000-0000-0000-000000000099","claims":{"role":"authenticated"}}') -> 'claims' ->> 'role',
  'authenticated',
  'hook keeps the standard claims'
);

-- ---------------------------------------------------------------------------
-- As the cashier (staff role)
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.act_as('a0000000-0000-0000-0000-000000000003',
  (select permissions from public.roles where key = 'staff'), '{b0000000-0000-0000-0000-000000000001}');

select results_eq(
  $$ select code from public.locations order by code $$,
  array['DT'],
  'staff only see their own locations'
);
select results_eq(
  $$ select first_name from public.staff $$,
  array['Cyril'],
  'without staff.view you only see yourself'
);
update public.business set name = 'Hacked';
select isnt((select name from public.business), 'Hacked', 'business settings need settings.manage');
update public.roles set permissions = '{*}' where key = 'staff';
select isnt((select permissions from public.roles where key = 'staff'), '{*}'::text[], 'roles need roles.manage');

-- ---------------------------------------------------------------------------
-- As the manager (no roles.manage, has staff.view only)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('a0000000-0000-0000-0000-000000000002',
  (select permissions from public.roles where key = 'manager') || '{staff.manage,roles.manage}'::text[],
  '{b0000000-0000-0000-0000-000000000001}');

select throws_ok(
  $$ insert into public.roles (name, permissions) values ('Sneaky', '{settings.manage}') $$,
  '42501', 'You cannot give a role permissions you do not have.',
  'cannot create a role with permissions you lack'
);
select lives_ok(
  $$ insert into public.roles (name, permissions) values ('Senior cashier', '{pos.sell,sales.refund}') $$,
  'can create a role within your own permissions'
);
select throws_ok(
  $$ insert into public.roles (name, permissions) values ('Typo', '{pos.sel}') $$,
  '22023', 'Unknown permission(s): pos.sel',
  'unknown permission keys are rejected'
);
select throws_ok(
  $$ update public.staff set role_id = (select id from public.roles where key = 'admin')
      where id = 'c0000000-0000-0000-0000-000000000003' $$,
  '42501', 'You cannot give someone a role with permissions you do not have.',
  'cannot promote someone above your own permissions'
);
select throws_ok(
  $$ update public.staff set location_ids = '{b0000000-0000-0000-0000-000000000002}'
      where id = 'c0000000-0000-0000-0000-000000000002' $$,
  '42501', 'You cannot change your own role, locations or status.',
  'cannot change your own access'
);
select throws_ok(
  $$ update public.staff set all_locations = true where id = 'c0000000-0000-0000-0000-000000000003' $$,
  '42501', 'Only admins can give access to all locations.',
  'only admins grant all-location access'
);
select throws_ok(
  $$ update public.staff set location_ids = '{b0000000-0000-0000-0000-000000000001,b0000000-0000-0000-0000-000000000002}'
      where id = 'c0000000-0000-0000-0000-000000000003' $$,
  '42501', 'You can only give access to locations you can access yourself.',
  'cannot give access to a location you cannot access'
);
select throws_ok(
  $$ update public.staff set location_ids = '{b0000000-0000-0000-0000-0000000000ff}'
      where id = 'c0000000-0000-0000-0000-000000000003' $$,
  '23503', null,
  'unknown locations are rejected'
);
select lives_ok(
  $$ update public.staff set phone = '+961 3 000000' where id = 'c0000000-0000-0000-0000-000000000003' $$,
  'can edit other staff details'
);

-- ---------------------------------------------------------------------------
-- As the owner (admin, *)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('a0000000-0000-0000-0000-000000000001', '{*}', '{*}');

select throws_ok(
  $$ update public.roles set permissions = '{pos.sell}' where key = 'admin' $$,
  '42501', 'The Admin role always has every permission.',
  'the admin role cannot be weakened'
);
select throws_ok(
  $$ update public.roles set deleted_at = now() where key = 'manager' $$,
  '42501', 'System roles cannot be deleted.',
  'system roles cannot be deleted'
);
select lives_ok(
  $$ update public.roles set permissions = permissions || '{reports.financial}' where key = 'manager' $$,
  'admins can change system role permissions'
);
select lives_ok(
  $$ update public.staff set all_locations = true where id = 'c0000000-0000-0000-0000-000000000003' $$,
  'admins can grant all-location access'
);
select throws_ok(
  $$ update public.business set branding = '{"primary":"red"}' $$,
  '22023', 'branding.primary must be a #RRGGBB color.',
  'brand colors must be hex'
);
select lives_ok(
  $$ update public.business set name = 'Cedar Market', branding = '{"primary":"#0E7C66"}' $$,
  'admins can update the business and branding'
);
select throws_ok(
  $$ update public.business set deleted_at = now() $$,
  '42501', null,
  'the business record cannot be deleted'
);
select throws_ok(
  $$ insert into public.locations (name, code) values ('Bad code', 'dt-1') $$,
  '23514', null,
  'location codes are short and uppercase'
);
select throws_ok(
  $$ insert into public.locations (name, code) values ('Downtown 2', 'DT') $$,
  '23505', null,
  'location codes are unique'
);

-- ---------------------------------------------------------------------------
-- Before login (anon): only public branding
-- ---------------------------------------------------------------------------
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select is(
  public.get_public_branding() ->> 'name',
  'Cedar Market',
  'the sign-in page can read the business name'
);
select is(
  public.get_public_branding() -> 'branding' ->> 'primary',
  '#0E7C66',
  'the sign-in page can read the brand color'
);

select * from finish();
rollback;
