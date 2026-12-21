-- Phase 10: app errors logged in the tenant's database (log_app_error, app_errors, app_error_list).
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

create or replace function pg_temp.act_as(p_permissions text[], p_staff uuid, p_sub uuid)
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'app_permissions', p_permissions,
    'location_ids', array['f9700000-0000-0000-0000-000000000001'], 'staff_id', p_staff
  )::text, true),
  set_config('request.headers', json_build_object(
    'x-device-id', 'zz-device-97', 'x-location-id', 'f9700000-0000-0000-0000-000000000001')::text, true);
$$;

create or replace function pg_temp.err(p_fingerprint text, p_extra jsonb default '{}')
returns jsonb language sql as $$
  select public.log_app_error(jsonb_build_object(
    'fingerprint', p_fingerprint, 'source', 'web', 'kind', 'TypeError',
    'message', 'zz97 cannot read properties of undefined', 'stack', 'at x (app.js:1:2)',
    'route', '/dashboard/sales', 'release', '0.1.0', 'user_agent', 'zz test') || p_extra);
$$;

insert into public.locations (id, name, code, type)
values ('f9700000-0000-0000-0000-000000000001', 'zz Errors Store', 'ZER', 'store');
insert into public.staff (id, first_name, role_id, location_ids) values
  ('c9700000-0000-0000-0000-0000000000a1', 'zz Errors Cashier', (select id from public.roles where key = 'staff'),
   array['f9700000-0000-0000-0000-000000000001']::uuid[]),
  ('c9700000-0000-0000-0000-0000000000a2', 'zz Errors Manager', (select id from public.roles where key = 'manager'),
   array['f9700000-0000-0000-0000-000000000001']::uuid[]);

create temporary table result (name text primary key, value jsonb);
grant all on result to authenticated;

set local role authenticated;

-- signed in as a cashier
select pg_temp.act_as((select permissions from public.roles where key = 'staff'),
  'c9700000-0000-0000-0000-0000000000a1', 'c0000000-0000-0000-0000-0000000097a1');

insert into result values ('first', pg_temp.err('zz97-one'));
select is((select value ->> 'ok' from result where name = 'first'), 'true', 'a signed-in user logs an error');
insert into result values ('again', pg_temp.err('zz97-one'));
select is((select (value ->> 'id', value ->> 'occurrences') from result where name = 'again'),
  ((select value ->> 'id' from result where name = 'first'), '2'::text),
  'the same error again counts on the same row');
select is(pg_temp.err('zz97-bad', '{"source":"elsewhere"}') ->> 'reason', 'invalid', 'an unknown source is refused');
select is(pg_temp.err('', '{}') ->> 'reason', 'invalid', 'a fingerprint is required');
select is(public.log_app_error('"nonsense"') ->> 'reason', 'invalid', 'nonsense input is refused without raising');

select is((select count(*)::int from public.app_errors), 0, 'a cashier can''t read the log');
select is((select count(*)::int from public.app_error_list), 0, 'nor the list');
select throws_ok($$ insert into public.app_errors (fingerprint, source, message) values ('x', 'web', 'x') $$,
  '42501', null, 'nobody writes to the log directly');

-- a loop in the app can't fill the table
select pg_temp.err('zz97-loop-' || n) from generate_series(1, 28) n;
select is(pg_temp.err('zz97-loop-29') ->> 'ok', 'true', '30 errors a minute are logged');
select is(pg_temp.err('zz97-loop-30') ->> 'reason', 'rate_limited', 'the 31st new one is dropped');

-- signed out
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select is(pg_temp.err('zz97-out') ->> 'reason', 'signed_out', 'nothing is logged without a user');
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select public.log_app_error('{}') $$, '42501', null, 'anon can''t call it');
reset role;

-- what was stored
select is(
  (select (staff_id, device_id, location_id, occurrences, route) from public.app_errors
    where id = (select (value ->> 'id')::uuid from result where name = 'first')),
  ('c9700000-0000-0000-0000-0000000000a1'::uuid, 'zz-device-97'::text, 'f9700000-0000-0000-0000-000000000001'::uuid,
   2, '/dashboard/sales'::text),
  'the row has the person, device and store from the request'
);

-- a manager reads it
set local role authenticated;
select pg_temp.act_as((select permissions from public.roles where key = 'manager'),
  'c9700000-0000-0000-0000-0000000000a2', 'c0000000-0000-0000-0000-0000000097a2');
select is((select count(*)::int from public.app_error_list where message like 'zz97%'), 30,
  'a manager (audit.view) sees the errors');
select is((select staff_name from public.app_error_list where fingerprint = 'zz97-one'), 'zz Errors Cashier',
  'with the person''s name');
select is(pg_temp.err('zz97-big', jsonb_build_object('context', jsonb_build_object('blob', repeat('x', 6000))))
            ->> 'ok', 'true', 'an oversized context is replaced, not refused');

select * from finish();
rollback;
