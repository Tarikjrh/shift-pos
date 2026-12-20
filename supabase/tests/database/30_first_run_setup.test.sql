-- First-run setup: the first sign-up becomes Admin, exactly once.
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

-- Start from "not set up", even if the dev project has been set up for real.
update public.staff set status = 'inactive'
 where role_id = (select id from public.roles where key = 'admin');

insert into auth.users (id, email) values
  ('d0000000-0000-0000-0000-000000000001', 'first@test.local'),
  ('d0000000-0000-0000-0000-000000000002', 'second@test.local');

-- Before sign-in
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select is(public.setup_status() ->> 'needsSetup', 'true', 'a fresh business needs setup');
select throws_ok(
  $$ select public.complete_first_run_setup('A', 'B', 'Biz', 'Store', 'ST') $$,
  '42501', null,
  'setup needs a signed-in user'
);

-- First user, signed in but not staff yet
set local role authenticated;
select set_config('request.jwt.claims', json_build_object(
  'sub', 'd0000000-0000-0000-0000-000000000001', 'role', 'authenticated',
  'app_permissions', '[]'::json
)::text, true);

select ok(not private.is_privileged(), 'a signed-in user is not privileged');
select set_config('shiftpos.system_action', 'on', true);
select ok(not private.is_privileged(), 'users cannot fake a system action');
select set_config('shiftpos.system_action', '', true);

select throws_ok(
  $$ select public.complete_first_run_setup('', '', 'Biz', 'Store', 'ST') $$,
  '22023', null,
  'name, business and location are required'
);

select lives_ok(
  $$ select public.complete_first_run_setup('Tarek', 'Haddad', 'Cedar Market', 'Setup Test Store', 'sts') $$,
  'the first user completes setup'
);

select ok(not private.is_privileged(), 'the system action ends with the function');

-- What setup created (checked as the system, bypassing RLS)
reset role;
select set_config('request.jwt.claims', '', true);

select is(
  (select r.key from public.staff s join public.roles r on r.id = s.role_id
    where s.user_id = 'd0000000-0000-0000-0000-000000000001'),
  'admin',
  'the first user is an Admin'
);
select ok(
  (select all_locations and status = 'active' and email = 'first@test.local' and display_name = 'Tarek Haddad'
     from public.staff where user_id = 'd0000000-0000-0000-0000-000000000001'),
  'with every location, active, with name and email'
);
select is((select name from public.business), 'Cedar Market', 'the business is named');
select is(
  (select code from public.locations where name = 'Setup Test Store' and deleted_at is null),
  'STS',
  'the first store is created with an uppercase code'
);
select is(
  (select default_location_id from public.staff where user_id = 'd0000000-0000-0000-0000-000000000001'),
  (select id from public.locations where name = 'Setup Test Store' and deleted_at is null),
  'the store is the admin''s default location'
);
select is(
  (select count(*)::int from public.audit_log
    where actor_id = 'd0000000-0000-0000-0000-000000000001' and via = 'app'
      and table_name in ('business', 'locations', 'staff')),
  3,
  'setup is in the audit log under the user who did it'
);
select ok(
  (public.custom_access_token_hook('{"user_id":"d0000000-0000-0000-0000-000000000001","claims":{}}')
    -> 'claims' -> 'app_permissions') ? '*',
  'their next token carries every permission'
);

-- Setup is over
select is(public.setup_status() ->> 'needsSetup', 'false', 'setup is no longer needed');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object(
  'sub', 'd0000000-0000-0000-0000-000000000002', 'role', 'authenticated'
)::text, true);

select throws_ok(
  $$ select public.complete_first_run_setup('Eve', 'X', 'Mine now', 'Store', 'EV') $$,
  '55000', 'This business is already set up.',
  'nobody else can run setup afterwards'
);

select * from finish();
rollback;
