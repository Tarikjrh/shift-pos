-- Sign-in log: PIN attempts at tills and interactive sign-ins via the auth hook.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

-- ---------------------------------------------------------------------------
-- Fixtures (as the system)
-- ---------------------------------------------------------------------------
-- Isolate from real data on the dev project: other staff can't clash (e.g. same PIN).
update public.staff set status = 'inactive' where status = 'active';

insert into auth.users (id, email) values
  ('b2000000-0000-0000-0000-000000000001', 'sam@test.local'),
  ('b2000000-0000-0000-0000-000000000002', 'dana@test.local'),
  ('b2000000-0000-0000-0000-000000000003', 'nobody@test.local');

insert into public.locations (id, name, code) values
  ('c2000000-0000-0000-0000-000000000001', 'Log Store', 'LGS'),
  ('c2000000-0000-0000-0000-000000000002', 'Log Other', 'LGO');

insert into public.staff (id, user_id, first_name, role_id, location_ids) values
  ('d2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'Sam',
   (select id from public.roles where key = 'staff'), '{c2000000-0000-0000-0000-000000000001}'),
  ('d2000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000002', 'Dana',
   (select id from public.roles where key = 'staff'), '{c2000000-0000-0000-0000-000000000002}');

select public.set_staff_pin('d2000000-0000-0000-0000-000000000001', '3691');
select public.set_staff_pin('d2000000-0000-0000-0000-000000000002', '4702');

select set_config('test.token',
  public.register_device('c2000000-0000-0000-0000-000000000001', 'Log till') ->> 'token', true);

-- ---------------------------------------------------------------------------
-- PIN attempts (as the pin-login Edge Function)
-- ---------------------------------------------------------------------------
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

select public.verify_staff_pin(current_setting('test.token'), 'd2000000-0000-0000-0000-000000000001', '0000');
select public.verify_staff_pin(current_setting('test.token'), 'd2000000-0000-0000-0000-000000000001', '3691');
select public.verify_staff_pin(current_setting('test.token'), 'd2000000-0000-0000-0000-000000000002', '4702');
select public.verify_staff_pin(current_setting('test.token'), 'd2000000-0000-0000-0000-000000000001', '0000')
  from generate_series(1, 5);
select public.verify_staff_pin(current_setting('test.token'), 'd2000000-0000-0000-0000-000000000001', '3691');

reset role;
select set_config('request.jwt.claims', '', true);

select results_eq(
  $$ select outcome from public.sign_ins
      where staff_id = 'd2000000-0000-0000-0000-000000000001' order by id $$,
  array['wrong_pin', 'success', 'wrong_pin', 'wrong_pin', 'wrong_pin', 'wrong_pin', 'wrong_pin', 'locked_out'],
  'every PIN attempt is logged: wrong, right, then the lockout'
);
select is(
  (select detail from public.sign_ins
    where staff_id = 'd2000000-0000-0000-0000-000000000001' and outcome = 'wrong_pin'
    order by id desc limit 1),
  'Locked for 5 minutes',
  'the attempt that triggers the lockout says so'
);
select is(
  (select outcome from public.sign_ins where staff_id = 'd2000000-0000-0000-0000-000000000002'),
  'not_allowed',
  'signing in at a location you don''t work at is logged as not allowed'
);
select ok(
  (select bool_and(s.register_id = r.id and s.location_id = 'c2000000-0000-0000-0000-000000000001' and s.method = 'pin')
     from public.sign_ins s, public.registers r
    where r.name = 'Log till' and s.staff_id in ('d2000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000002')),
  'PIN sign-ins record the till and its location'
);
select ok(
  (select bool_and(user_id = 'b2000000-0000-0000-0000-000000000001') from public.sign_ins
    where staff_id = 'd2000000-0000-0000-0000-000000000001'),
  'and the login used'
);

-- ---------------------------------------------------------------------------
-- Email/password sign-ins through the auth hook
-- ---------------------------------------------------------------------------
select ok(
  public.custom_access_token_hook(
    '{"user_id":"b2000000-0000-0000-0000-000000000002","authentication_method":"password","claims":{"role":"authenticated"}}'
  ) -> 'claims' ->> 'app_role' = 'staff',
  'the hook still returns the claims'
);
select is(
  (select method || ':' || outcome from public.sign_ins
    where user_id = 'b2000000-0000-0000-0000-000000000002' and method <> 'pin'),
  'password:success',
  'a password sign-in is logged'
);

select public.custom_access_token_hook(
  '{"user_id":"b2000000-0000-0000-0000-000000000002","authentication_method":"token_refresh","claims":{}}');
select public.custom_access_token_hook(
  '{"user_id":"b2000000-0000-0000-0000-000000000002","authentication_method":"magiclink","claims":{}}');
select is(
  (select count(*)::int from public.sign_ins
    where user_id = 'b2000000-0000-0000-0000-000000000002' and method <> 'pin'),
  1,
  'token refreshes and the PIN login''s magic link are not logged twice'
);

select public.custom_access_token_hook(
  '{"user_id":"b2000000-0000-0000-0000-000000000003","authentication_method":"password","claims":{}}');
select is(
  (select outcome from public.sign_ins where user_id = 'b2000000-0000-0000-0000-000000000003'),
  'not_allowed',
  'a login that is not an active staff member is logged as not allowed'
);

-- ---------------------------------------------------------------------------
-- Who can read it
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', json_build_object(
  'sub', 'b2000000-0000-0000-0000-000000000002', 'role', 'authenticated',
  'staff_id', 'd2000000-0000-0000-0000-000000000002',
  'app_permissions', (select to_json(permissions) from public.roles where key = 'staff')
)::text, true);

select ok(
  (select bool_and(staff_id = 'd2000000-0000-0000-0000-000000000002') and count(*) > 0 from public.sign_ins),
  'staff see only their own sign-ins'
);

select set_config('request.jwt.claims', json_build_object(
  'sub', 'b2000000-0000-0000-0000-000000000001', 'role', 'authenticated',
  'app_permissions', json_build_array('audit.view')
)::text, true);
select ok(
  (select count(*) >= 11 from public.sign_ins),
  'audit.view sees everyone''s sign-ins'
);
select throws_ok(
  $$ insert into public.sign_ins (method, outcome) values ('pin', 'success') $$,
  '42501', null, 'nobody can write to the log from the app'
);

reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok(
  $$ update public.sign_ins set outcome = 'success' $$,
  '42501', null, 'the log cannot be edited, even by admins'
);
select throws_ok(
  $$ delete from public.sign_ins $$,
  '42501', null, 'or deleted'
);

select * from finish();
rollback;
